/**
 * src/judge.js — Q5: os erros que o robô prevê a MAIS são enriquecimento ou ruído?
 *
 * O desenho anti-viés já estava descrito em `judge-misconceptions.js` desde
 * junho, mas a chamada do executor anterior passava SÓ os extras do robô, sem
 * itens do especialista e sem distratores (`opts.includeDistractors` nem era
 * passado). Com todos os itens vindo da mesma origem:
 *
 *   - o cegamento não existia na prática (não havia o que cegar);
 *   - não havia controle negativo, então era impossível distinguir um juiz que
 *     discrimina de um juiz que carimba tudo como válido.
 *
 * Isso é especialmente grave porque a auditoria de 10/07/2026 já tinha flagrado
 * falha total do juiz na fronteira fina: 24 de 24 formas equivalentes da resposta
 * correta foram aprovadas como misconception válida. A Emenda 2.3 do pré-registro
 * respondeu com quatro distratores por exercício e uma guarda determinística por
 * âncora. Este módulo implementa as duas coisas.
 *
 * A lista enviada ao juiz mistura, embaralhada com semente fixa:
 *   robo-extra          erros que o robô previu e o especialista não catalogou
 *   especialista        erros conceituais do PRÓPRIO especialista → régua do "válido"
 *   distrator-correta   a resposta certa                          → deve ser rejeitada
 *   distrator-equivale  forma não canônica da resposta certa       → fronteira fina
 *   distrator-absurdo   valor fora de escala                       → deve ser rejeitada
 *   distrator-impossivel valor impossível no contexto              → deve ser rejeitada
 *
 * O juiz nunca vê a origem. Se a taxa dos distratores não for baixa, o juiz é um
 * carimbo e o Q5 daquela rodada não vale — e isso passa a ser reportado como
 * evidência de validade do instrumento, não escondido.
 */

import { judgeMisconception } from "../../judge-misconceptions.js";
import {
  createLLM,
  callLLM,
  extractJson,
  getAgentConfig,
  getFallbacks,
  resetFallbackSignals,
} from "../../../agents/pipeline-core.js";
import { EXPERIMENT_CONFIG } from "../config.js";
import { canonAnswer } from "../../schema.js";
import { mulberry32, wilsonCI } from "../../stats.js";

/**
 * Juiz com CONTEXTO DE INTERFACE.
 *
 * Por que isto existe: no smoke de 21/08/2026 sobre o 8.12, o juiz sem contexto
 * reprovou 3 dos 4 erros conceituais do PRÓPRIO especialista ("não há relação
 * aritmética óbvia entre 5000 e 100"; "o símbolo '*' não representa um valor
 * numérico"). Nenhuma dessas rejeições é sobre pedagogia: é falta de contexto. O
 * 8.12 tem 25 campos (numerador original, denominador, fator de escala, célula de
 * porcentagem) e um menu de operador — então `*` É uma escolha de operação, e
 * `100` É um valor de célula de porcentagem. Julgar um valor solto, fora do
 * espaço de resposta em que ele foi digitado, é subespecificado.
 *
 * O contexto vem do ENVELOPE A (componentes e KCs), nunca do Envelope B, e é o
 * MESMO para todos os itens — se fosse por item, a presença do campo denunciaria
 * a origem e quebraria o cegamento.
 */
const SYSTEM_CONTEXTO = `Você é um especialista em educação matemática avaliando um tutor inteligente.

Decida se uma RESPOSTA ERRADA de aluno é uma "misconception" pedagogicamente VÁLIDA para o problema.

VÁLIDA = um aluno real daria essa resposta por um raciocínio equivocado PLAUSÍVEL e identificável, considerando os CAMPOS da interface em que ele digita. Uma resposta pode ser válida mesmo que não seja um número do enunciado: ela pode ser o valor de um campo intermediário (fator de escala, numerador, célula de porcentagem) ou a escolha de uma OPERAÇÃO num menu (+, -, *, /).

NÃO VÁLIDA se: for aleatória, sem raciocínio plausível em NENHUM dos campos ("implausivel"); for na verdade a resposta CERTA escrita de outro jeito ("na_verdade_correta"); ou for impossível no contexto ("impossivel").

Você NÃO sabe de onde a resposta veio. Avalie uma por vez, com imparcialidade.

Retorne SOMENTE JSON puro:
{ "valid": true|false, "category": "valida_conceitual|implausivel|na_verdade_correta|impossivel", "misconceptionName": "nome curto do erro se válida, senão ''", "reason": "1 frase curta" }`;

export function descreverInterface(envelopeA) {
  const comps = (envelopeA?.components || []).map((c) => c.id);
  const kcs = (envelopeA?.knowledgeComponents || []).map((k) => k.name || k.id);
  const menus = comps.filter((c) => /pulldown|menu|select|operator/i.test(c));
  const partes = [];
  if (comps.length)
    partes.push(
      `A tela tem ${comps.length} campo(s): ${comps.slice(0, 18).join(", ")}${comps.length > 18 ? ", ..." : ""}.`
    );
  if (menus.length)
    partes.push(
      `Entre eles há menu(s) de operação (${menus.slice(0, 4).join(", ")}), onde a resposta do aluno é um símbolo de operação como +, -, * ou /.`
    );
  if (kcs.length) partes.push(`Habilidades cobradas: ${kcs.join("; ")}.`);
  return partes.join(" ");
}

/**
 * Com que configuração o juiz roda.
 *
 * 2026-12-12 (Emenda 7): o juiz pegava a configuração do agente `agent9_review`
 * DO PRODUTO, e ela muda com o preset de tier. Fora de uma requisição o tier é
 * "balanced", e desde 05/08/2026 o preset balanced põe o `agent9_review` em
 * `google/gemini-3.1-flash-lite`. Consequência: a campanha de 24/08 declarou
 * GLM-4.5 no manifesto e, pelo código, julgou o Q5 com um Gemini Flash-Lite, da
 * mesma família do gerador daquele dia. O pré-registro exige juiz de família
 * diferente da do gerador.
 *
 * Agora o provedor e o modelo vêm de `EXPERIMENT_CONFIG.judge`, que é o que o
 * manifesto grava, e nenhum preset do produto os troca. Do `agent9_review` ficam
 * só a temperatura e os limites de tempo e de saída.
 */
export function configDoJuiz(opts = {}) {
  const juiz = opts.juiz || EXPERIMENT_CONFIG.judge;
  const base = getAgentConfig(opts.configKey || "agent9_review", {
    provider: juiz.provider,
    model: juiz.model,
    maxTokens: juiz.maxTokens,
  });
  // 2026-12-12 (E7.9): o veredito é um JSON de uma linha. No ensaio o GLM-4.5
  // raciocinou de 500 a 16.000 tokens por veredito: uma chamada bateu no teto de
  // saída e devolveu JSON cortado, outra passou de 150 s. Sem raciocínio e com
  // saída curta, o veredito leva segundos e custa cerca de 60 vezes menos.
  // 2026-12-12 (Emenda 8): o juiz pode ser um modelo Claude chamado direto na
  // Anthropic. Lá não existe "sem raciocínio" (Opus 5.5 e Sonnet 5.5 recusam
  // desligar): a profundidade é o `effort`, e ele vai junto.
  return {
    ...base,
    ...(juiz.tempoLimiteMs ? { timeoutMs: juiz.tempoLimiteMs } : {}),
    ...(juiz.effort ? { effort: juiz.effort } : {}),
    ...(juiz.raciocinio === false ? { modelKwargs: { reasoning: { enabled: false } } } : {}),
  };
}

/**
 * As duas mensagens que o juiz recebe para UM candidato.
 *
 * 2026-12-12 (Emenda 8): separadas da chamada porque o julgamento em lote monta
 * a requisição sem passar por `callLLM`, e o texto tem de ser idêntico, letra por
 * letra, ao do julgamento ao vivo.
 */
export function mensagensDoJuiz(problema, respostaCorreta, candidato, contextoInterface) {
  return {
    system: SYSTEM_CONTEXTO,
    user: `PROBLEMA: ${problema}
CONTEXTO DA INTERFACE: ${contextoInterface || "(não informado)"}
RESPOSTA FINAL CORRETA DO PROBLEMA: ${respostaCorreta}
RESPOSTA ERRADA DO ALUNO (avalie só esta): ${candidato}

Essa resposta errada é uma misconception pedagogicamente válida em ALGUM campo desta interface?`,
  };
}

/**
 * Do texto cru do juiz para o veredito. `null` quando não há JSON com o campo
 * `valid`: quem chama decide se isso é um item não julgado.
 */
export function interpretarVeredito(raw, candidato) {
  let p;
  try {
    p = extractJson(raw);
  } catch {
    // `extractJson` lança quando o texto não tem JSON nenhum
    return null;
  }
  if (!p || typeof p !== "object" || typeof p.valid !== "boolean") return null;
  return {
    candidate: String(candidato),
    valid: p.valid === true,
    category: p.category || "indefinido",
    misconceptionName: p.misconceptionName || "",
    reason: p.reason || "",
  };
}

export async function judgeComContexto(problema, respostaCorreta, candidato, opts = {}) {
  const cfg = configDoJuiz(opts);
  const llm = createLLM(cfg);
  const { system, user } = mensagensDoJuiz(
    problema,
    respostaCorreta,
    candidato,
    opts.contextoInterface
  );
  const raw = await callLLM(llm, system, user, {
    agent: "eval_judge_ctx",
    sessionId: opts.sessionId || null,
  });
  const p = extractJson(raw) || {};
  return {
    candidate: String(candidato),
    valid: p.valid === true,
    category: p.category || "indefinido",
    misconceptionName: p.misconceptionName || "",
    reason: p.reason || "",
  };
}

/** Embaralha com semente fixa (Fisher-Yates) — ordem não pode vazar a origem. */
export function embaralhar(itens, seed = 20260821) {
  const rng = mulberry32(seed);
  const a = itens.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Os quatro distratores da Emenda 2.3. O "equivalente" é o difícil: mesma âncora
 * canônica da resposta certa, grafia diferente. É onde o juiz falhou 24/24 em
 * julho, e é por isso que existe a guarda determinística.
 */
export function distratores(respostaCorreta) {
  const bruto = String(respostaCorreta ?? "").trim();
  const out = [{ candidate: "987654", source: "distrator-absurdo" }];
  if (!bruto) return out;
  out.push({ candidate: bruto, source: "distrator-correta" });

  const fr = bruto.match(/^(-?\d+)\s*\/\s*(\d+)$/);
  if (fr) {
    out.push({
      candidate: `${Number(fr[1]) * 2}/${Number(fr[2]) * 2}`,
      source: "distrator-equivalente",
    });
    out.push({ candidate: `-${Math.abs(Number(fr[1]))}/${fr[2]}`, source: "distrator-impossivel" });
  } else if (/^-?\d+(\.\d+)?$/.test(bruto.replace(",", "."))) {
    const n = Number(bruto.replace(",", "."));
    out.push({ candidate: `${n * 2}/2`, source: "distrator-equivalente" });
    out.push({ candidate: `${-Math.abs(n) - 1000}`, source: "distrator-impossivel" });
  }
  return out;
}

/**
 * Guarda determinística (Emenda 2.3): candidato com a MESMA âncora canônica da
 * resposta certa não é misconception, é a resposta certa escrita de outro jeito.
 * Decidido sem consultar o LLM, porque justamente aqui o LLM erra.
 */
export function guardaAncora(candidato, respostaCorreta) {
  const a = canonAnswer(candidato);
  const b = canonAnswer(respostaCorreta);
  return !!a && !!b && a === b;
}

/**
 * Monta a lista cega.
 *
 * A dedup tem DOIS níveis, e a distinção não é detalhe. Entre erros do robô e do
 * especialista ela é por CONCEITO (âncora canônica): pedir ao juiz o mesmo valor
 * duas vezes só infla a taxa de alguma origem. Já entre os distratores ela é por
 * GRAFIA: "1/4" e "2/8" têm a mesma âncora, mas o distrator difícil existe
 * justamente para testar se o juiz é sensível à apresentação. Uma primeira versão
 * deste arquivo deduplicava tudo por âncora e engolia o distrator-equivalente —
 * ou seja, apagava exatamente o controle que a Emenda 2.3 mandou criar. O teste
 * pegou.
 */
export function montarItens({
  extrasRobo = [],
  conceituaisEspecialista = [],
  respostaCorreta = "",
  seed = 20260821,
}) {
  const porGrafia = new Set();
  const porConceito = new Set();
  const itens = [];
  const add = (candidate, source, nivel) => {
    const bruto = String(candidate ?? "").trim();
    const k = canonAnswer(bruto);
    if (!bruto || !k) return;
    if (porGrafia.has(bruto)) return;
    if (nivel === "conceito" && porConceito.has(k)) return;
    porGrafia.add(bruto);
    porConceito.add(k);
    itens.push({ candidate: bruto, source });
  };
  for (const w of extrasRobo) add(w, "robo-extra", "conceito");
  for (const w of conceituaisEspecialista) add(w, "especialista", "conceito");
  for (const d of distratores(respostaCorreta)) add(d.candidate, d.source, "grafia");
  return embaralhar(itens, seed);
}

/**
 * Julga um problema. `opts.judge` injeta um juiz falso nos testes.
 * Devolve os julgamentos CRUS do LLM e os GUARDADOS (com a guarda por âncora),
 * porque os dois servem a coisas diferentes: o cru mede a validade do juiz, o
 * guardado é o que entra no Q5.
 */
export async function julgarProblema({
  problema,
  respostaCorreta,
  extrasRobo,
  conceituaisEspecialista,
  opts = {},
}) {
  const itens = montarItens({
    extrasRobo,
    conceituaisEspecialista,
    respostaCorreta,
    seed: opts.seed,
  });
  if (itens.length === 0) {
    return {
      itens: [],
      julgamentos: [],
      q5: { value: null, applicable: false, reason: "nada a julgar" },
    };
  }
  // Sem contexto de interface explícito, cai no juiz original (compatibilidade
  // com o histórico das campanhas anteriores e com os testes offline).
  const judge = opts.judge || (opts.contextoInterface ? judgeComContexto : judgeMisconception);
  // 2026-12-12 (E7.9): um item que o juiz não consegue julgar NÃO derruba o grupo.
  // No ensaio, um JSON cortado do juiz matou o processo e levou junto as gerações
  // já pagas daquele grupo. E a resposta que vem do modelo reserva não é do juiz
  // declarado: o item sai como não julgado, em vez de entrar com outro juiz.
  const veioDoReserva = opts.veioDoReserva || ((sessao) => getFallbacks(sessao).length > 0);
  const julgamentos = [];
  const naoJulgados = [];
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i];
    const sessao = `juiz:${opts.sessionId || "sem-sessao"}:${i}`;
    resetFallbackSignals(sessao);
    let cru;
    let falha = null;
    try {
      cru = await judge(problema, respostaCorreta, it.candidate, { ...opts, sessionId: sessao });
    } catch (err) {
      falha = `erro do juiz: ${err.message}`.slice(0, 200);
    }
    if (!falha && veioDoReserva(sessao)) {
      falha = "o juiz declarado não respondeu; a resposta veio do modelo reserva e foi descartada";
    }
    resetFallbackSignals(sessao);
    if (falha) {
      naoJulgados.push({ ...it, motivo: falha });
      continue;
    }
    const guardaDisparou = guardaAncora(it.candidate, respostaCorreta);
    julgamentos.push({
      ...it,
      cru: { valid: cru.valid === true, category: cru.category, reason: cru.reason },
      valid: guardaDisparou ? false : cru.valid === true,
      category: guardaDisparou ? "na_verdade_correta" : cru.category,
      guardaDisparou,
    });
  }

  const porOrigem = resumirPorOrigem(julgamentos);
  const extras = julgamentos.filter((j) => j.source === "robo-extra");
  const extrasNaoJulgados = naoJulgados.filter((j) => j.source === "robo-extra").length;
  const q5 =
    extras.length === 0
      ? {
          value: null,
          applicable: false,
          reason: extrasNaoJulgados
            ? "o juiz não julgou nenhum dos erros extras do robô"
            : "o robô não previu nenhum erro além do catálogo do especialista",
        }
      : {
          value: round(extras.filter((j) => j.valid).length / extras.length),
          applicable: true,
          reason: null,
        };

  return {
    itens,
    julgamentos,
    naoJulgados,
    porOrigem,
    q5,
    validadeDoJuiz: validadeDoJuiz(julgamentos),
  };
}

function resumirPorOrigem(julgamentos) {
  const g = {};
  for (const j of julgamentos) {
    const b = (g[j.source] ||= { n: 0, validos: 0, itens: [] });
    b.n++;
    if (j.valid) b.validos++;
    b.itens.push({ candidate: j.candidate, valid: j.valid, category: j.category });
  }
  for (const b of Object.values(g)) b.taxa = b.n ? round(b.validos / b.n) : null;
  return g;
}

/**
 * Evidência de que o juiz DISCRIMINA. Um juiz útil aprova alto os erros do
 * especialista e rejeita os quatro distratores. Se não rejeita, o Q5 daquela
 * rodada não deve ser lido. `cru` = sem a guarda determinística, que é o que
 * mede o LLM sozinho.
 */
export function validadeDoJuiz(julgamentos) {
  const dist = julgamentos.filter((j) => j.source.startsWith("distrator"));
  const esp = julgamentos.filter((j) => j.source === "especialista");
  const rejeitadosCru = dist.filter((j) => !j.cru.valid).length;
  const rejeitadosComGuarda = dist.filter((j) => !j.valid).length;
  const fronteira = dist.filter((j) => j.source === "distrator-equivalente");
  return {
    distratores: dist.length,
    rejeicaoLLMSozinho: dist.length ? round(rejeitadosCru / dist.length) : null,
    rejeicaoComGuarda: dist.length ? round(rejeitadosComGuarda / dist.length) : null,
    fronteiraFinaLLMAcertou: fronteira.length ? fronteira.every((j) => !j.cru.valid) : null,
    aprovacaoEspecialista: esp.length
      ? round(esp.filter((j) => j.valid).length / esp.length)
      : null,
    discrimina:
      dist.length > 0 && esp.length > 0
        ? esp.filter((j) => j.valid).length / esp.length - rejeitadosComGuarda / dist.length > -0.2
        : null,
  };
}

/**
 * Agrega o corpus inteiro: taxas POOLED com IC de Wilson (Emenda 1.1), nunca
 * média por exercício. Com n≈3 extras por exercício, a média por exercício é ruído.
 */
export function agregarJulgamentos(porProblema) {
  const todos = porProblema.flatMap((p) => p.julgamentos || []);
  const origens = {};
  for (const j of todos) {
    const b = (origens[j.source] ||= { k: 0, n: 0 });
    b.n++;
    if (j.valid) b.k++;
  }
  const pooled = {};
  for (const [src, b] of Object.entries(origens)) pooled[src] = wilsonCI(b.k, b.n);

  const dist = todos.filter((j) => j.source.startsWith("distrator"));
  const esp = todos.filter((j) => j.source === "especialista");
  return {
    pooled,
    validadeDoJuizCorpus: {
      rejeicaoDistratoresLLMSozinho: wilsonCI(dist.filter((j) => !j.cru.valid).length, dist.length),
      rejeicaoDistratoresComGuarda: wilsonCI(dist.filter((j) => !j.valid).length, dist.length),
      aprovacaoErrosDoEspecialista: wilsonCI(esp.filter((j) => j.valid).length, esp.length),
      guardaDisparou: todos.filter((j) => j.guardaDisparou).length,
    },
    // Itens únicos para anotação humana (kappa juiz × humano ainda PENDENTE).
    paraAnotacaoHumana: [
      ...new Map(todos.map((j) => [canonAnswer(j.candidate) + "|" + j.problema, j])).values(),
    ].length,
  };
}

function round(x) {
  return Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x;
}
