/**
 * src/run.js — orquestração da campanha.
 *
 * Regras que a versão anterior não tinha e que mudam o que o resultado significa:
 *
 *  FALHA É FALHA. Antes, um problema que lançava exceção era logado e sumia do
 *  denominador, o que fazia um modelo instável melhorar a própria média ao
 *  falhar. Agora cada problema termina em um de três estados declarados:
 *  `ok`, `falha` (conta contra o braço) ou `inapto` (o corpus não permite medir
 *  aquele problema, e o motivo fica registrado).
 *
 *  SEM CHAVE, NÃO RODA. Antes, sem variáveis de ambiente a campanha ia até o fim
 *  e gravava números plausíveis vindos de um fallback interno. Agora falha na
 *  primeira chamada e diz por quê.
 *
 *  O MODELO QUE RESPONDEU FICA REGISTRADO. O `pipeline-core` tem um fallback de
 *  emergência que reexecuta em outro modelo quando o primário falha. Numa
 *  pergunta como RQ2 ("quanto depende do LLM?") isso é contaminação de braço:
 *  o JSON gravava o modelo pretendido. Aqui cada corrida zera e lê os sinais de
 *  fallback, e uma corrida contaminada é marcada e excluída da atribuição.
 *
 *  RÉPLICAS. Os agentes rodam com temperatura acima de zero. Com uma corrida por
 *  problema, a diferença entre braços fica confundida com ruído. São k réplicas
 *  semeadas por problema, reportadas por corrida E na união (que é a leitura
 *  "quanto o sistema cobre se você deixar ele tentar k vezes").
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { runWithRequestContext } from "../../../agents/config/request-context.js";
import { getFallbacks, resetFallbackSignals } from "../../../agents/pipeline-core.js";
import { REGISTRY_HASH } from "../../../agents/config/agent-registry.js";
import { simulateStudentsReal } from "../../simulate-students-real.js";
import { authorGraphWithDiagnostics } from "../../author-graph.js";
import { normalizeEducaoff } from "../../schema.js";
import { canonAnswer } from "../../schema.js";
import { listarProblemas, construirEnvelopes } from "./envelopes.js";
import {
  q1Integridade,
  q2Cobertura,
  q3aEstados,
  q3aOrdemAceita,
  q3bErrosNoLugar,
  q3cDicasNoLugar,
  q4Remediacao,
} from "./metrics.js";
import { julgarProblema, agregarJulgamentos, descreverInterface, embaralhar } from "./judge.js";
import {
  agregarMetrica,
  vereditoNaoInferioridade,
  pDiferencaBracos,
  holm,
  taxaPooled,
} from "./stats.js";

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

/** Verificação dura de ambiente. Sem isto, uma campanha vazia passa por campanha. */
export function exigirAmbiente(modelos = []) {
  const faltando = [];
  if (!process.env.OPENROUTER_API_KEY) faltando.push("OPENROUTER_API_KEY");
  // Modelo chamado direto na Anthropic precisa da chave dela. Sem a checagem, a
  // falta só apareceria problema a problema, como falha de cada réplica.
  if (modelos.some((m) => m.provider === "anthropic") && !process.env.ANTHROPIC_API_KEY) {
    faltando.push("ANTHROPIC_API_KEY");
  }
  if (faltando.length) {
    throw new Error(
      `Ambiente incompleto: ${faltando.join(", ")}. Rode com:\n` +
        `  DOTENV_CONFIG_PATH=../../../.env node -r dotenv/config <script>\n` +
        `Sem isso os agentes falham em silêncio e a campanha grava resultado vazio.`
    );
  }
}

// 2026-08-23: TETO DE SAÍDA. O experimento roda com `tier: "custom"`, que não é
// premium nem balanced, então nenhum preset de tier se aplica e valia a base do
// registry: 16000 tokens. Em produção, os presets dão 24000 para estes mesmos
// agentes. A campanha estava, portanto, medindo os agentes com um teto MENOR do
// que o de produção — e depois que a regra da tela passou a exigir um passo por
// campo (25 no 8.12), a saída passou a bater no teto: 7 de 130 chamadas
// terminaram com `completionTokens: 16000` e JSON cortado no meio de um valor,
// sem recuperação possível.
//
// Um teto que morde faz a medida ser do TETO, não do agente. Fixado no mesmo
// valor da produção.
const TETO_DE_SAIDA = 24000;

/**
 * O que muda na chamada dos três agentes-aluno para um modelo do experimento.
 *
 * 2026-12-12 (Emenda 7): além de provedor, modelo e teto de saída, o modelo pode
 * declarar em config.js o nível de raciocínio (`raciocinio`) e que o provedor
 * não aceita temperatura (`aceitaTemperatura: false`). Os dois viram parâmetros
 * do corpo da requisição. Um modelo que não declara nenhum dos dois (os de
 * agosto) sai exatamente como saía.
 *
 * `temperature: undefined` é de propósito: a chave presente com valor indefinido
 * sobrepõe a temperatura do agente na montagem da requisição, e o JSON a omite.
 */
export function ajustesDoModelo(modelo) {
  // Anthropic direta (E7.10): o nível de raciocínio vai pelo parâmetro da própria
  // API (`output_config.effort`), que o cliente monta a partir de `effort`. A
  // temperatura nunca é enviada por esse caminho.
  if (modelo.provider === "anthropic") {
    return {
      provider: "anthropic",
      model: modelo.model,
      maxTokens: TETO_DE_SAIDA,
      ...(modelo.tempoLimiteMs ? { timeoutMs: modelo.tempoLimiteMs } : {}),
      ...(modelo.raciocinio ? { effort: modelo.raciocinio } : {}),
    };
  }
  const extras = {};
  if (modelo.raciocinio) extras.reasoning = { effort: modelo.raciocinio };
  if (modelo.aceitaTemperatura === false) extras.temperature = undefined;
  return {
    provider: modelo.provider,
    model: modelo.model,
    maxTokens: TETO_DE_SAIDA,
    // Tempo limite do cliente. O limite duro por chamada vem do piso que
    // `rodarReplica` põe no contexto da requisição, com o mesmo valor.
    ...(modelo.tempoLimiteMs ? { timeoutMs: modelo.tempoLimiteMs } : {}),
    ...(Object.keys(extras).length ? { modelKwargs: extras } : {}),
  };
}

/** A primeira recusa do modelo entre os motivos de queda no reserva, ou null. */
export function recusaEm(fallbacks) {
  const f = (fallbacks || []).find((x) => /^REFUSAL\b/.test(String(x.error || "")));
  return f ? `${f.agent}: ${String(f.error).slice(0, 160)}` : null;
}

/**
 * Quantas vezes uma réplica é tentada. 2026-12-12 (Emenda 7, E7.9): réplica que
 * falha por infraestrutura (tempo limite, corpo vazio, erro do provedor, ou
 * resposta vinda do modelo reserva) é refeita UMA vez. Com três réplicas a perda
 * de uma era absorvida pela mediana; na sondagem dos modelos de topo há uma
 * réplica só, e perder a réplica é perder o problema. Vale para todo modelo.
 *
 * RECUSA do modelo não é refeita (E7.10): é uma resposta, e se repete.
 */
export const TENTATIVAS_POR_REPLICA = 2;

/**
 * As `n` réplicas de um problema, numeradas de 1 a n, cada uma com a sua nova
 * tentativa. Em paralelo quando pedido: as réplicas são independentes (cada uma
 * tem a sua sessão), e uma depois da outra o Qwen4 levaria cerca de doze horas
 * para os 98 problemas. O resultado volta sempre na ordem das réplicas.
 */
export async function rodarReplicas(n, fn, { emParalelo = false } = {}) {
  const uma = async (k) => ({ ...(await comNovaTentativa(() => fn(k))), replica: k });
  const numeros = Array.from({ length: n }, (_, i) => i + 1);
  if (emParalelo) return Promise.all(numeros.map(uma));
  const runs = [];
  for (const k of numeros) runs.push(await uma(k));
  return runs;
}

/**
 * Roda `fn` até dar certo ou acabarem as tentativas. "Dar certo" é réplica com
 * estado ok e sem contaminação. Devolve a última tentativa, com quantas foram.
 */
export async function comNovaTentativa(fn, max = TENTATIVAS_POR_REPLICA) {
  let r;
  let tentativas = 0;
  do {
    tentativas++;
    try {
      r = await fn(tentativas);
    } catch (err) {
      r = { estado: "falha", motivoFalha: err.message, metrics: null };
    }
  } while ((r.estado !== "ok" || r.contaminadoPorFallback) && !r.recusa && tentativas < max);
  return { ...r, tentativas };
}

/**
 * Sorteia `n` problemas de uma lista, com semente.
 *
 * 2026-12-12 (Emenda 7): a sondagem dos modelos de topo roda numa amostra por
 * pacote, porque o pacote inteiro não cabe no orçamento. Pegar "os n primeiros"
 * (`--limit`) pegaria problemas vizinhos, que nestes pacotes costumam ser
 * variações do mesmo molde. O sorteio depende só dos NOMES e da semente, nunca
 * do modelo: dois modelos sorteados no mesmo pacote recebem os mesmos problemas,
 * e é isso que deixa compará-los problema a problema. A saída volta na ordem do
 * pacote.
 */
export function sortearAmostra(casos, n, seed = 42) {
  if (!Number.isInteger(n) || n <= 0) throw new Error("amostra precisa ser um inteiro positivo");
  const emOrdem = casos.slice().sort((a, b) => a.caso.localeCompare(b.caso));
  const escolhidos = new Set(
    embaralhar(emOrdem, seed)
      .slice(0, n)
      .map((c) => c.caso)
  );
  return casos.filter((c) => escolhidos.has(c.caso));
}

/**
 * Quais problemas de um pacote uma corrida mede: todos, um caso, os primeiros
 * `limite`, ou `amostra` sorteados. A amostra é sorteada só entre os problemas
 * que o corpus permite medir: sortear um inapto gastaria uma vaga sem medir nada.
 */
export function selecionarProblemas(casos, { apenasCaso, limite, amostra, seed = 42 } = {}) {
  let alvo = casos;
  if (apenasCaso) alvo = alvo.filter((c) => c.caso === apenasCaso || c.caso.includes(apenasCaso));
  if (limite) alvo = alvo.slice(0, limite);
  if (!amostra) return { alvo, sorteio: null };
  const aptos = alvo.filter(
    (c) =>
      construirEnvelopes(c.brdPath, c.manifesto, {
        caso: c.caso,
        camposDaInterface: c.camposDaInterface,
        semantica: c.semantica,
      }).usabilidade.apto
  );
  alvo = sortearAmostra(aptos, Math.min(amostra, aptos.length), seed);
  return {
    alvo,
    sorteio: {
      pedidos: amostra,
      aptos: aptos.length,
      semente: seed,
      casos: alvo.map((c) => c.caso),
    },
  };
}

/** Uma réplica: autora o grafo e mede tudo que não depende de LLM juiz. */
async function rodarReplica({ envA, envB, modelo, dominio, caso, replica, opts = {} }) {
  const sessionId = `${dominio}:${caso}:${modelo.id}:r${replica}`;
  resetFallbackSignals(sessionId);

  const ajustes = ajustesDoModelo(modelo);
  const customOverrides = {
    agent3a_advanced: ajustes,
    agent3b_atrisk: ajustes,
    agent3c_average: ajustes,
  };

  let traces, autoria, autoriaIndice;
  const t0 = Date.now();
  const contexto = {
    customOverrides,
    tier: "custom",
    hardTimeoutFloorMs: modelo.tempoLimiteMs || 0,
  };
  await runWithRequestContext(contexto, async () => {
    traces = await simulateStudentsReal(envA, {
      discipline: "Matemática",
      topic: envA.problem?.slice(0, 80) || "—",
      difficulty: envA.difficulty,
      sessionId,
      always3c: true, // o skip3c da produção depende de quantos erros o 3b achou,
      // o que faria os braços diferirem em número de dicas por um caminho que não
      // é o modelo. Na medição, os três agentes sempre rodam.
      //
      // 2026-08-22 (braço de CONTROLE): desliga o bloco de tela no prompt dos
      // agentes-aluno.
      //
      // ATENÇÃO, e isto foi corrigido depois de uma auditoria: este braço NÃO
      // reproduz o comportamento anterior à inversão de ordem. A semântica dos
      // componentes (`tipoNaTela`, `oQueE`, `opcoes`) e a regra "cada campo é um
      // passo em potencial" continuam indo no seed nos DOIS braços, e ambas foram
      // acrescentadas em 22/08. O contraste isola o BLOCO DE PROMPT sobre um fundo
      // que já conhece a tela, então o efeito medido é PISO, não teto. Para medir
      // a inversão inteira é preciso também condicionar o seed (--sem-semantica).
      // Existe porque a campanha de 22/08 comparou contra um baseline que rodou
      // com OUTRO parser de JSON: 13 das 57 corridas dele perderam o trace inteiro
      // por truncamento, e o conserto do parser sozinho já levantaria a cobertura.
      // Sem este braço, o ganho medido mistura instrumentação com pedagogia.
      semTela: !!opts.semTela,
      // 2026-08-27: braço com restrições estruturais da tela (tipos + ordem).
      restricoesDeTela: opts.restricoesDeTela || null,
      semOrcamento: !!opts.semOrcamento,
      comOrcamento: !!opts.comOrcamento,
    });
    // MESMOS traces, DUAS compilações. É o desenho que isola o efeito da
    // ancoragem: qualquer diferença entre as duas colunas vem da regra, não de o
    // modelo ter respondido diferente. Nenhuma chamada de LLM a mais.
    autoria = authorGraphWithDiagnostics(envA, traces, { ancoragem: "conteudo" });
    autoriaIndice = authorGraphWithDiagnostics(envA, traces, { ancoragem: "indice" });
  });

  const fallbacks = getFallbacks(sessionId);
  // Sinal de qualidade barato e objetivo: o robô propôs a RESPOSTA CERTA como se
  // fosse erro? Acontece, e é um defeito real do catálogo — o juiz pega pela
  // guarda de âncora, mas o número precisa aparecer no relatório por si.
  const alvo = canonAnswer(envA.correctAnswer);
  const robo = normalizeEducaoff(autoria.graph, { source: `robo_${modelo.id}_r${replica}` });
  const roboIndice = normalizeEducaoff(autoriaIndice.graph, {
    source: `robo_idx_${modelo.id}_r${replica}`,
  });
  const prov = traces._provenance || {};

  const falhou = prov.fallbackCaminhoCorreto === true || !prov.agente3bOk;
  return {
    replica,
    sessionId,
    estado: falhou ? "falha" : "ok",
    motivoFalha: falhou
      ? prov.errosDeAgente?.length
        ? prov.errosDeAgente.map((e) => `${e.agente}: ${e.erro.slice(0, 120)}`).join(" | ")
        : prov.fallbackCaminhoCorreto
          ? "agente 3a não devolveu caminho"
          : "agente 3b não devolveu trace"
      : null,
    contaminadoPorFallback: fallbacks.length > 0,
    modelosDeFallback: fallbacks.map((f) => `${f.fallbackProvider}/${f.fallbackModel}`),
    // Por que cada agente caiu no modelo reserva. Sem isto, uma recusa do modelo
    // e um tempo limite saíam os dois como "contaminado por fallback".
    motivosDeFallback: fallbacks.map((f) => `${f.agent}: ${String(f.error || "").slice(0, 160)}`),
    // 2026-12-12 (E7.10): o modelo RECUSOU a requisição. No ensaio, o Opus 5.5
    // recusou o agente 3a nas duas tentativas (categoria reasoning_extraction: o
    // prompt pede o "pensamento explícito" de cada passo). Recusa é resposta do
    // modelo, não falha de infraestrutura: refazer dá a mesma recusa e paga de
    // novo os outros dois agentes.
    recusa: recusaEm(fallbacks),
    elapsedMs: Date.now() - t0,
    proveniencia: prov,
    compilacao: {
      ...autoria.diagnostics,
      misconceptionsIguaisAResposta: (autoria.graph.nodes || [])
        .flatMap((n) => n.misconceptions || [])
        .filter((m) => alvo && canonAnswer(m.wrongAnswer) === alvo).length,
    },
    grafo: autoria.graph,
    robo,
    metrics: {
      q1: q1Integridade(autoria.graph),
      q2: q2Cobertura(envB, robo),
      q3a: q3aEstados(envB, robo),
      // 2026-12-12 (Emenda 6): a mesma pergunta do Q3a, cobrando a ordem que o
      // grafo do especialista declara e não a da demonstração. Reportada AO LADO
      // do Q3a, nunca no lugar dele.
      q3aOrdem: q3aOrdemAceita(envB, robo),
      q3b: q3bErrosNoLugar(envB, robo),
      q3c: q3cDicasNoLugar(envB, robo),
      q4: q4Remediacao(robo, envA.correctAnswer),
      // 2026-08-22: Q4 do ESPECIALISTA, no MESMO instrumento e no mesmo problema.
      //
      // A docstring de q4Remediacao sempre prometeu que "o especialista vira a
      // régua daquele problema", mas isso nunca foi calculado: Q4 rodava só no
      // robô e era lida contra um ideal implícito meu. A auditoria mostrou o custo
      // disso — no 8.12 o especialista tirava ZERO em 19 de 19 e ninguém sabia,
      // então uma queda de Q4 do robô foi reportada como "regressão pedagógica"
      // contra uma régua que reprovava o próprio autor de referência.
      //
      // Com o par, nenhuma afirmação sobre Q4 precisa de limiar inventado: o
      // número do robô só significa alguma coisa ao lado do número do especialista
      // no mesmo problema.
      q4Especialista: q4Remediacao(envB, envA.correctAnswer),
    },
    // Braço de controle: a ancoragem antiga, por índice cru (fragilidade F1).
    metricsIndice: {
      q1: q1Integridade(autoriaIndice.graph),
      q2: q2Cobertura(envB, roboIndice),
      q3a: q3aEstados(envB, roboIndice),
      q3aOrdem: q3aOrdemAceita(envB, roboIndice),
      q3b: q3bErrosNoLugar(envB, roboIndice),
      q3c: q3cDicasNoLugar(envB, roboIndice),
      q4: q4Remediacao(roboIndice, envA.correctAnswer),
    },
    // Traces compactos: permitem reanalisar offline sem gastar LLM de novo.
    tracesCompactos: {
      passos: (traces.correctPath || []).map((x) => ({ kc: x.kc, result: x.result })),
      erros: (traces.misconceptions || []).map((x) => ({
        id: x.id,
        step: x.step,
        kc: x.kc,
        wrongAnswer: x.wrongAnswer,
      })),
    },
  };
}

/** Todas as réplicas de um problema, mais a leitura de união. */
export async function rodarProblema({
  dominio,
  caso,
  brdPath,
  manifesto,
  camposDaInterface,
  semantica,
  modelo,
  replicas = 3,
  opts = {},
}) {
  const xml = fs.readFileSync(brdPath);
  const {
    A: envA,
    B: envB,
    usabilidade,
    proveniencia,
  } = construirEnvelopes(brdPath, manifesto, {
    caso,
    sha256: sha(xml),
    camposDaInterface,
    semantica,
  });

  if (!usabilidade.apto) {
    const motivos = [];
    if (!usabilidade.enunciado) motivos.push("sem enunciado em nenhuma fonte");
    if (!usabilidade.respostaUtilizavel)
      motivos.push("resposta correta não extraível (só sentinela)");
    if (!usabilidade.temReferenciaDeErro)
      motivos.push(
        // Emenda 6: no 6.18 `1frac` o erro existe no arquivo, mas é de outro ramo
        // ou de um componente que a tela esconde. Dizer isso, e não "não catalogou".
        usabilidade.errosEmComponenteOculto || usabilidade.errosForaDoRamo
          ? "os erros que o especialista catalogou não são alcançáveis pelo aluno deste problema (outro ramo ou componente escondido)"
          : "o especialista não catalogou erro conceitual"
      );
    return {
      caso,
      estado: "inapto",
      motivo: motivos.join("; "),
      usabilidade,
      proveniencia: { ...proveniencia, sha256: sha(xml) },
    };
  }

  const runs = [];
  runs.push(
    ...(await rodarReplicas(
      replicas,
      (k) => rodarReplica({ envA, envB, modelo, dominio, caso, replica: k, opts }),
      { emParalelo: !!opts.replicasEmParalelo }
    ))
  );

  const ok = runs.filter((r) => r.estado === "ok" && !r.contaminadoPorFallback);
  if (ok.length === 0) {
    return {
      caso,
      estado: "falha",
      motivo: runs
        .map(
          (r) =>
            (r.recusa && `recusa do modelo (${r.recusa})`) ||
            r.motivoFalha ||
            (r.motivosDeFallback?.length
              ? `contaminado por fallback (${r.motivosDeFallback.join("; ")})`
              : "contaminado por fallback")
        )
        .join(" | "),
      usabilidade,
      proveniencia: { ...proveniencia, sha256: sha(xml) },
      runs: runs.map(despirGrafo),
    };
  }

  // União das réplicas: o sistema cobre quanto se puder tentar k vezes?
  const uniao = {
    ...ok[0].robo,
    misconceptions: dedupPorAncora(ok.flatMap((r) => r.robo.misconceptions)),
  };
  const q2Uniao = q2Cobertura(envB, uniao);

  return {
    caso,
    estado: "ok",
    usabilidade,
    proveniencia: { ...proveniencia, sha256: sha(xml) },
    envelopeA: {
      problem: envA.problem,
      correctAnswer: envA.correctAnswer,
      componentes: envA.components.map((c) => c.id),
      kcs: envA.knowledgeComponents.map((k) => k.id),
    },
    replicasOk: ok.length,
    replicasFalha: runs.length - ok.length,
    runs: runs.map(despirGrafo),
    // A métrica reportada por problema é a MEDIANA das réplicas válidas, não a
    // primeira nem a melhor: com temperatura > 0 a primeira é uma amostra
    // arbitrária e a melhor é seleção pós-hoc.
    metrics: medianaDasReplicas(ok, "metrics"),
    metricsIndice: medianaDasReplicas(ok, "metricsIndice"),
    uniaoDeReplicas: { q2: q2Uniao, extras: q2Uniao.extras || [] },
  };
}

/**
 * Tira o grafo pesado do JSON, mas guarda um RESUMO do lado do robô.
 *
 * 2026-08-21: a primeira versão descartava `robo` inteiro, e aí qualquer pergunta
 * do tipo "em que estado o robô pendurou esse erro?" exigia re-rodar os agentes,
 * ou seja, gastar LLM de novo e nem reproduzir o mesmo grafo (temperatura > 0).
 * O resumo é pequeno e responde à maioria das inspeções.
 */
function despirGrafo(r) {
  const { grafo: _grafo, robo, ...resto } = r;
  if (!robo) return resto;
  return {
    ...resto,
    resumoRobo: {
      passos: (robo.steps || []).map((s) => s.key),
      misconceptions: (robo.misconceptions || []).map((m) => ({
        chave: m.key,
        valor: m.wrongAnswer,
        passo: m.stepKey,
      })),
      dicasPorPasso: (robo.hints || []).reduce(
        (acc, h) => ((acc[h.stepKey] = (acc[h.stepKey] || 0) + 1), acc),
        {}
      ),
    },
  };
}

function dedupPorAncora(miscs) {
  const vistos = new Set();
  const out = [];
  for (const m of miscs) {
    const k = canonAnswer(m.wrongAnswer);
    if (!k || vistos.has(k)) continue;
    vistos.add(k);
    out.push(m);
  }
  return out;
}

function medianaDasReplicas(runs, campo = "metrics") {
  const chaves = ["q1", "q2", "q3a", "q3aOrdem", "q3b", "q3c", "q4", "q4Especialista"];
  const out = {};
  for (const c of chaves) {
    const vals = runs
      .map((r) => r[campo]?.[c])
      .filter((m) => m && m.applicable !== false && Number.isFinite(m.value));
    if (!vals.length) {
      const primeiro = runs[0]?.[campo]?.[c];
      out[c] = primeiro || { value: null, applicable: false, reason: "sem réplica válida" };
      continue;
    }
    const ordenado = vals.map((m) => m.value).sort((a, b) => a - b);
    const mediana = ordenado[Math.floor((ordenado.length - 1) / 2)];
    const rep = vals.find((m) => m.value === mediana);
    out[c] = { ...rep, replicas: vals.length, valoresPorReplica: ordenado };
  }
  return out;
}

/** Campanha completa de um braço (um modelo) sobre um domínio. */
export async function rodarCampanha({
  dominio,
  modelo,
  replicas = 3,
  limite = null,
  amostra = null,
  seed = 42,
  apenasCaso = null,
  pularJuiz = false,
  judgeOpts = {},
  onProgresso = null,
  opts = {},
}) {
  const { pacote, casos } = listarProblemas(dominio.dir);
  const { alvo, sorteio } = selecionarProblemas(casos, { apenasCaso, limite, amostra, seed });

  const resultados = [];
  for (let i = 0; i < alvo.length; i++) {
    const c = alvo[i];
    const r = await rodarProblema({
      dominio: dominio.id,
      caso: c.caso,
      brdPath: c.brdPath,
      manifesto: c.manifesto,
      camposDaInterface: c.camposDaInterface,
      semantica: c.semantica,
      modelo,
      replicas,
      opts,
    });

    if (r.estado === "ok" && !pularJuiz) {
      const envB = construirEnvelopes(c.brdPath, c.manifesto, {
        caso: c.caso,
        camposDaInterface: c.camposDaInterface,
        semantica: c.semantica,
      }).B;
      const conceituais = envB.misconceptions
        .filter((m) => !m.mechanical)
        .map((m) => m.wrongAnswer);
      const envAcompleto = construirEnvelopes(c.brdPath, c.manifesto, {
        caso: c.caso,
        camposDaInterface: c.camposDaInterface,
        semantica: c.semantica,
      }).A;
      const j = await julgarProblema({
        problema: r.envelopeA.problem,
        respostaCorreta: r.envelopeA.correctAnswer,
        extrasRobo: r.uniaoDeReplicas.extras,
        conceituaisEspecialista: conceituais,
        opts: { contextoInterface: descreverInterface(envAcompleto), ...judgeOpts },
      });
      r.metrics.q5 = j.q5;
      r.julgamentos = j.julgamentos.map((x) => ({ ...x, problema: c.caso }));
      // itens que o juiz declarado não julgou (erro, ou resposta do modelo reserva)
      if (j.naoJulgados?.length) r.naoJulgados = j.naoJulgados;
      r.validadeDoJuiz = j.validadeDoJuiz;
    }
    resultados.push(r);
    if (onProgresso) onProgresso(i + 1, alvo.length, r);
  }
  return { pacote, dominio: dominio.id, modelo, replicas, resultados, sorteio };
}

/** Agrega um braço: ICs de cluster semeados, exclusões declaradas, juiz pooled. */
export function agregarBraco(campanha, opts = {}) {
  const ok = campanha.resultados.filter((r) => r.estado === "ok");
  const inaptos = campanha.resultados.filter((r) => r.estado === "inapto");
  const falhas = campanha.resultados.filter((r) => r.estado === "falha");
  const seed = opts.seed ?? 42;

  const metricas = {};
  const _linhas = {};
  for (const chave of ["q1", "q2", "q3a", "q3aOrdem", "q3b", "q3c", "q4", "q4Especialista", "q5"]) {
    metricas[chave] = agregarMetrica(ok, chave, { seed });
    _linhas[chave] = ok
      .filter((r) => r.metrics?.[chave]?.applicable && Number.isFinite(r.metrics[chave].value))
      .map((r) => ({ value: r.metrics[chave].value, cluster: r.caso }));
  }
  metricas.q2Uniao = agregarMetrica(
    ok.map((r) => ({ caso: r.caso, metrics: { q2Uniao: r.uniaoDeReplicas?.q2 } })),
    "q2Uniao",
    { seed }
  );

  const metricasIndice = {};
  for (const chave of ["q1", "q2", "q3a", "q3aOrdem", "q3b", "q3c", "q4"]) {
    metricasIndice[chave] = agregarMetrica(
      ok.map((r) => ({ caso: r.caso, metrics: r.metricsIndice || {} })),
      chave,
      { seed }
    );
  }

  const ancoragem = ok
    .flatMap((r) => r.runs.map((x) => x.compilacao?.ancoragem))
    .filter(Boolean)
    .reduce(
      (acc, d) => {
        acc.total += d.total || 0;
        acc.porConteudo += d.porConteudo || 0;
        acc.rejeitadasIgualAResposta += d.rejeitadasIgualAResposta || 0;
        for (const [k, v] of Object.entries(d.porFonte || {}))
          acc.porFonte[k] = (acc.porFonte[k] || 0) + v;
        return acc;
      },
      { total: 0, porConteudo: 0, rejeitadasIgualAResposta: 0, porFonte: {} }
    );

  const juiz = agregarJulgamentos(ok.filter((r) => r.julgamentos));
  juiz.naoJulgados = ok.reduce((s, r) => s + (r.naoJulgados?.length || 0), 0);
  const descartes = ok.flatMap((r) => r.runs.filter((x) => x.compilacao).map((x) => x.compilacao));

  return {
    dominio: campanha.dominio,
    modelo: campanha.modelo,
    replicas: campanha.replicas,
    _linhas,
    n: {
      total: campanha.resultados.length,
      medidos: ok.length,
      inaptos: inaptos.length,
      falhas: falhas.length,
    },
    inaptos: inaptos.map((r) => ({ caso: r.caso, motivo: r.motivo })),
    falhas: falhas.map((r) => ({ caso: r.caso, motivo: r.motivo })),
    metricas,
    metricasIndice,
    ancoragem,
    juiz,
    // Quanto do "erro não coberto" é descarte de FORMATO e não incapacidade:
    // o graphForge rejeita misconception sem valor concreto ou com template.
    compilacao: {
      propostas: descartes.reduce((s, d) => s + (d.misconceptionsPropostas || 0), 0),
      compiladas: descartes.reduce((s, d) => s + (d.misconceptionsCompiladas || 0), 0),
      descartadasPeloFiltro: descartes.reduce((s, d) => s + (d.descartadasPeloFiltro || 0), 0),
      misconceptionsIguaisAResposta: descartes.reduce(
        (s, d) => s + (d.misconceptionsIguaisAResposta || 0),
        0
      ),
    },
    // Sem segundo especialista não há banda HH e o veredito é recusado.
    naoInferioridade: vereditoNaoInferioridade(
      ok
        .filter((r) => r.metrics.q2?.applicable)
        .map((r) => ({ value: r.metrics.q2.value, cluster: r.caso })),
      opts.bandaHH || null,
      { seed, margin: opts.margin ?? null }
    ),
  };
}

/** RQ2: compara braços com Holm sobre a família de comparações. */
export function compararBracos(agregados, metrica = "q2", opts = {}) {
  const pares = [];
  for (let i = 0; i < agregados.length; i++)
    for (let j = i + 1; j < agregados.length; j++) pares.push([agregados[i], agregados[j]]);

  const brutos = pares.map(([a, b]) => {
    const la = linhas(a, metrica);
    const lb = linhas(b, metrica);
    const r = pDiferencaBracos(la, lb, { seed: opts.seed ?? 42 });
    return { a: a.modelo.id, b: b.modelo.id, ...r };
  });
  const ajustados = holm(
    brutos.map((x) => x.p),
    opts.alpha ?? 0.05
  );
  return brutos.map((x, i) => ({ ...x, ...ajustados[i] }));
}

function linhas(agregado, metrica) {
  return (agregado._linhas?.[metrica] || []).slice();
}

/**
 * Com que versão do código esta campanha rodou.
 *
 * 2026-12-12: a campanha de 24/08 não deixou esse registro. O artigo teve de
 * declarar que "a versão usada para publicar os resultados não comprova qual
 * versão foi executada", e a única pista era comparar data de arquivo com data
 * de commit. `sujo: true` quer dizer que havia mudança não gravada na hora da
 * execução, ou seja, que o commit sozinho NÃO descreve o que rodou. Fora de um
 * repositório git (ou sem git na máquina) os campos saem nulos, nunca inventados.
 */
export function versaoDoCodigo() {
  const aqui = path.dirname(fileURLToPath(import.meta.url));
  const git = (...args) =>
    execFileSync("git", args, { cwd: aqui, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    return {
      commit: git("rev-parse", "HEAD").trim(),
      branch: git("rev-parse", "--abbrev-ref", "HEAD").trim(),
      // só o que é versionado conta: `results/` e `node_modules` ficam de fora
      sujo: git("status", "--porcelain", "--untracked-files=no").trim() !== "",
    };
  } catch {
    return { commit: null, branch: null, sujo: null };
  }
}

/** Grava a campanha com a proveniência completa exigida para replicação. */
export function gravarCampanha(dir, nome, payload) {
  fs.mkdirSync(dir, { recursive: true });
  const manifesto = {
    experimento: "validacao_ctat_educaoff_2026",
    gravadoEm: new Date().toISOString(),
    node: process.version,
    registryHash: REGISTRY_HASH,
    codigo: versaoDoCodigo(),
    // 2026-12-12 (Emenda 6): com que referência do especialista os números
    // deste arquivo foram calculados. Arquivo sem este campo é anterior à
    // emenda (bifurcações anexadas, só a ordem da demonstração).
    referencia: "emenda-6",
    ...payload.manifesto,
  };
  // 2026-08-27: o spread de `payload` vinha DEPOIS e sobrescrevia o manifesto
  // enriquecido, porque `payload` carrega a própria chave `manifesto`. Efeito:
  // os 13 arquivos de campanha gravados até 24/08 estão sem `gravadoEm`, sem
  // `node` e sem `registryHash`, e a única prova de que rodaram no instrumento
  // consertado é comparar mtime de arquivo com data de commit.
  fs.writeFileSync(
    path.join(dir, `${nome}.json`),
    JSON.stringify({ ...payload, manifesto }, null, 2),
    "utf8"
  );
  return path.join(dir, `${nome}.json`);
}

export { taxaPooled };
