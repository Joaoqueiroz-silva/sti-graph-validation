/**
 * src/juiz-posterior.mjs — o Q5 julgado DEPOIS da geração (Emenda 8).
 *
 * A rodada de 12/12/2026 gerou sem julgar (`--sem-juiz`, E7.11) e guardou, em cada
 * arquivo de grupo, os erros que o robô previu a mais (`uniaoDeReplicas.extras`).
 * Este módulo julga esses erros sem gerar nada de novo.
 *
 * Três decisões que não são óbvias:
 *
 *   - UM VEREDITO POR RESPOSTA ESCRITA. O juiz recebe o problema, a tela, a
 *     resposta certa e uma resposta errada, e nunca a origem. O veredito depende
 *     só disso, então a mesma resposta errada proposta por quatro modelos é
 *     julgada uma vez e vale para os quatro. Além de custar menos, tira do juiz a
 *     chance de tratar dois modelos de jeito diferente no mesmo item.
 *   - A LISTA DE CADA MODELO É A DO JUIZ EMBUTIDO. Para cada modelo e problema,
 *     os itens saem de `montarItens`, a mesma função que a rodada usaria com o
 *     juiz ligado (erros extras do modelo, erros do especialista, distratores).
 *     Com um juiz que responde igual à mesma pergunta, o Q5 daqui é o de lá.
 *   - RESPOSTA SEM VEREDITO NÃO VIRA "INVÁLIDO". Recusa, erro, resposta do modelo
 *     reserva ou texto sem veredito deixam o item NÃO JULGADO, contado à parte.
 *     O juiz embutido lia um JSON sem o campo `valid` como "não válido"; aqui
 *     isso inflaria a rejeição sem o juiz ter dito nada.
 *
 * As funções de leitura e de análise são puras. As que chamam modelo recebem o
 * cliente por parâmetro, para o teste rodar sem rede.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { EXPERIMENT_CONFIG } from "../config.js";
import { listarProblemas, construirEnvelopes } from "./envelopes.js";
import {
  montarItens,
  guardaAncora,
  descreverInterface,
  mensagensDoJuiz,
  interpretarVeredito,
} from "./judge.js";
import { wilsonCI, mulberry32, percentile } from "./stats.js";
import { ChatAnthropicDireto } from "../../../agents/anthropic-client.js";

/**
 * Os juízes que este módulo conhece. O `id` vira o nome da pasta dos vereditos.
 *
 * `familia` é o laboratório do modelo. A regra do pré-registro é juiz de família
 * diferente da do gerador; a Emenda 8 declara o desvio (Opus julgando erros que
 * Haiku e Sonnet propuseram) e a checagem que o acompanha.
 */
export const JUIZES = Object.freeze({
  "opus-5.5": Object.freeze({
    id: "opus-5.5",
    rotulo: "Claude Opus 5.5",
    familia: "anthropic",
    provider: "anthropic",
    model: "claude-opus-5-5",
    preco: Object.freeze({ entrada: 4, saida: 20 }),
    // Opus 5.5 não deixa desligar o raciocínio. `low` é o nível dos geradores (E7.4).
    effort: "low",
    // O veredito é um JSON de uma linha, mas o teto conta o raciocínio também.
    maxTokens: 4000,
    tempoLimiteMs: 120000,
  }),
  "glm-4.5-raciocinando": Object.freeze({
    id: "glm-4.5-raciocinando",
    rotulo: "GLM-4.5 raciocinando",
    familia: "zhipu",
    provider: "openrouter",
    model: "z-ai/glm-4.5",
    preco: Object.freeze({ entrada: 0.6, saida: 2.2 }),
    // Sem `raciocinio: false`: o modelo raciocina como no ensaio de E7.9, onde
    // gastou de 500 a 16.000 tokens por veredito. O teto e o tempo cobrem isso.
    maxTokens: 20000,
    tempoLimiteMs: 300000,
  }),
  "glm-4.5": Object.freeze({
    ...EXPERIMENT_CONFIG.judge,
    id: "glm-4.5",
    rotulo: "GLM-4.5 sem raciocínio",
    familia: "zhipu",
  }),
});

/** O laboratório de um gerador, pelo id do experimento. */
export function familiaDoGerador(modeloId, { config = EXPERIMENT_CONFIG } = {}) {
  const m = (config.models || []).find((x) => x.id === modeloId);
  if (m?.provider === "anthropic" || /^claude/i.test(String(modeloId))) return "anthropic";
  const dono = String(m?.model || modeloId).split("/")[0];
  return dono || "desconhecida";
}

const SEP = "\u001f";

/** Identidade de um veredito: o problema e a resposta errada como foi escrita. */
export const chaveDoVeredito = (problemaKey, candidato) => `${problemaKey}${SEP}${candidato}`;

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

/** Os arquivos de grupo de uma pasta de campanha, só com o que o juiz precisa. */
export function lerGrupos(pasta) {
  const grupos = [];
  for (const f of fs
    .readdirSync(pasta)
    .filter((x) => x.endsWith(".json"))
    .sort()) {
    const bytes = fs.readFileSync(path.join(pasta, f));
    let dados;
    try {
      dados = JSON.parse(bytes.toString("utf8"));
    } catch {
      continue;
    }
    const m = dados?.manifesto;
    // só arquivo de campanha: tem manifesto com domínio e um agregado
    if (!m?.dominio || !dados.agregado) continue;
    grupos.push({
      arquivo: f,
      sha256: sha256(bytes),
      dominio: m.dominio,
      modelo: m.modeloPretendido?.id || m.modeloPretendido?.model || null,
      replicas: m.replicas ?? null,
      amostra: !!m.amostra,
      problemas: (dados.resultados || [])
        .filter((r) => r.estado === "ok")
        .map((r) => ({
          caso: r.caso,
          problema: r.envelopeA?.problem ?? "",
          respostaCorreta: r.envelopeA?.correctAnswer ?? "",
          extras: (r.uniaoDeReplicas?.extras || []).map(String),
        })),
    });
  }
  return grupos;
}

/**
 * O que vem do CORPUS para cada problema de um pacote: os erros conceituais do
 * especialista (a régua do "válido") e a descrição da tela. É o que a rodada com
 * o juiz ligado tira do Envelope B e do Envelope A completo, e não fica guardado
 * no arquivo de grupo.
 */
export function referenciaDoCorpus(dominio, { config = EXPERIMENT_CONFIG } = {}) {
  const d = config.domains[dominio];
  if (!d) throw new Error(`pacote desconhecido: ${dominio}`);
  const { casos } = listarProblemas(d.dir);
  const out = new Map();
  for (const c of casos) {
    const env = construirEnvelopes(c.brdPath, c.manifesto, {
      caso: c.caso,
      camposDaInterface: c.camposDaInterface,
      semantica: c.semantica,
    });
    out.set(c.caso, {
      problema: env.A.problem,
      respostaCorreta: env.A.correctAnswer,
      conceituais: env.B.misconceptions.filter((m) => !m.mechanical).map((m) => m.wrongAnswer),
      contextoInterface: descreverInterface(env.A),
    });
  }
  return out;
}

/**
 * A referência do corpus em forma de arquivo: o que o juiz viu de cada problema
 * além do que o arquivo de grupo guarda. Com ela ao lado dos vereditos, as
 * tabelas do Q5 se refazem sem o corpus do especialista, que é material de
 * terceiros e pode não acompanhar os dados publicados.
 */
export function referenciaEmArquivo(trabalho) {
  const out = {};
  for (const reg of trabalho.problemas.values()) {
    (out[reg.dominio] ||= {})[reg.caso] = {
      problema: reg.problema,
      respostaCorreta: reg.respostaCorreta,
      conceituais: reg.conceituais,
      contextoInterface: reg.contextoInterface,
    };
  }
  return out;
}

/** O inverso: de um arquivo de referência para a função que `montarTrabalho` espera. */
export function referenciaDeArquivo(arquivo) {
  const dados = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  return (dominio) => {
    if (!dados[dominio]) throw new Error(`a referência guardada não tem o pacote ${dominio}`);
    return new Map(Object.entries(dados[dominio]));
  };
}

/**
 * Monta o trabalho do juiz para uma campanha.
 *
 * Devolve, por problema, a lista de itens de cada modelo (a do juiz embutido) e
 * os candidatos únicos. `pedidos` é a lista do que o juiz tem de responder, em
 * ordem fixa: um por (problema, resposta escrita).
 *
 * O enunciado e a resposta certa vêm do arquivo de grupo, que é o que o modelo
 * viu. Se dois grupos discordarem, ou se o corpus de hoje não casar com o que
 * está gravado, isto PARA: julgar com outro enunciado mediria outra coisa.
 */
export function montarTrabalho(
  grupos,
  { referencia = referenciaDoCorpus, soAmostra = false } = {}
) {
  const corpus = new Map();
  const doCorpus = (dominio) => {
    if (!corpus.has(dominio)) corpus.set(dominio, referencia(dominio));
    return corpus.get(dominio);
  };

  // Os problemas da sondagem: os que algum grupo sorteado mediu.
  const daAmostra = new Set();
  for (const g of grupos) {
    if (!g.amostra) continue;
    for (const p of g.problemas) daAmostra.add(`${g.dominio}/${p.caso}`);
  }
  if (soAmostra && daAmostra.size === 0) {
    throw new Error("--so-amostra pedido, mas nenhum grupo da pasta rodou por sorteio");
  }

  const problemas = new Map();
  for (const g of grupos) {
    for (const p of g.problemas) {
      const key = `${g.dominio}/${p.caso}`;
      if (soAmostra && !daAmostra.has(key)) continue;
      const ref = doCorpus(g.dominio).get(p.caso);
      if (!ref)
        throw new Error(`${key}: o problema está no grupo ${g.arquivo} e não está no corpus`);
      if (
        ref.problema !== p.problema ||
        String(ref.respostaCorreta) !== String(p.respostaCorreta)
      ) {
        throw new Error(
          `${key}: o enunciado ou a resposta certa do corpus não casa com o que ${g.arquivo} gravou. ` +
            "O corpus mudou desde a geração."
        );
      }
      let reg = problemas.get(key);
      if (!reg) {
        reg = {
          key,
          dominio: g.dominio,
          caso: p.caso,
          problema: p.problema,
          respostaCorreta: p.respostaCorreta,
          contextoInterface: ref.contextoInterface,
          conceituais: ref.conceituais,
          daAmostra: daAmostra.has(key),
          porModelo: new Map(),
          candidatos: new Map(),
        };
        problemas.set(key, reg);
      }
      if (reg.porModelo.has(g.modelo)) {
        throw new Error(`${key}: o modelo ${g.modelo} aparece em dois grupos da pasta`);
      }
      const itens = montarItens({
        extrasRobo: p.extras,
        conceituaisEspecialista: reg.conceituais,
        respostaCorreta: reg.respostaCorreta,
      });
      reg.porModelo.set(g.modelo, itens);
      for (const it of itens) {
        const c = reg.candidatos.get(it.candidate) || { fontes: new Set(), proponentes: new Set() };
        c.fontes.add(it.source);
        if (it.source === "robo-extra") c.proponentes.add(g.modelo);
        reg.candidatos.set(it.candidate, c);
      }
    }
  }

  const pedidos = [];
  for (const key of [...problemas.keys()].sort()) {
    const reg = problemas.get(key);
    for (const candidato of [...reg.candidatos.keys()].sort()) {
      pedidos.push({ chave: chaveDoVeredito(key, candidato), problemaKey: key, candidato });
    }
  }
  return { problemas, pedidos, modelos: [...new Set(grupos.map((g) => g.modelo))].sort() };
}

// ─────────────────────────────────────────────────────────────────────────────
// O arquivo de vereditos: uma linha por veredito, só acrescenta.
// ─────────────────────────────────────────────────────────────────────────────

/** Lê um arquivo `.jsonl`. Linha quebrada é ignorada; a última de cada chave vale. */
export function lerLinhas(arquivo) {
  const out = new Map();
  if (!fs.existsSync(arquivo)) return out;
  for (const linha of fs.readFileSync(arquivo, "utf8").split("\n")) {
    if (!linha.trim()) continue;
    try {
      const r = JSON.parse(linha);
      if (r?.chave) out.set(r.chave, r);
    } catch {
      // linha cortada por uma queda do processo: o item será pedido de novo
    }
  }
  return out;
}

export function anexarLinha(arquivo, registro) {
  fs.appendFileSync(arquivo, JSON.stringify(registro) + "\n");
}

/** Custo de uma quantidade de tokens no preço do juiz. `fator` 0,5 = lote. */
export function custoUSD(juiz, entrada, saida, fator = 1) {
  const p = juiz.preco || { entrada: 0, saida: 0 };
  return (((entrada || 0) * p.entrada + (saida || 0) * p.saida) / 1e6) * fator;
}

// ─────────────────────────────────────────────────────────────────────────────
// Julgamento em LOTE (Message Batches API da Anthropic): metade do preço.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * O corpo de um pedido de lote. É montado pela mesma classe que faz a chamada ao
 * vivo (`ChatAnthropicDireto.parametros`), então o modelo recebe a mesma
 * requisição nos dois modos.
 */
export function pedidoDeLote(pedido, reg, juiz, customId) {
  const { system, user } = mensagensDoJuiz(
    reg.problema,
    reg.respostaCorreta,
    pedido.candidato,
    reg.contextoInterface
  );
  const montador = new ChatAnthropicDireto({
    model: juiz.model,
    maxTokens: juiz.maxTokens,
    effort: juiz.effort,
    client: {},
  });
  return {
    custom_id: customId,
    params: montador.parametros([
      { role: "system", content: system },
      { role: "user", content: user },
    ]),
  };
}

/** De um resultado de lote para um veredito ou uma falha, com o uso de tokens. */
export function lerResultadoDeLote(resultado, candidato) {
  const r = resultado?.result || {};
  if (r.type !== "succeeded") {
    const erro = r.error?.error || r.error || {};
    const detalhe = [erro.type, erro.message].filter(Boolean).join(": ");
    return {
      falha: `lote: ${r.type || "sem resultado"}${detalhe ? ` (${detalhe})` : ""}`.slice(0, 200),
    };
  }
  const msg = r.message || {};
  const u = msg.usage || {};
  const uso = {
    entrada:
      (u.input_tokens || 0) +
      (u.cache_creation_input_tokens || 0) +
      (u.cache_read_input_tokens || 0),
    saida: u.output_tokens || 0,
  };
  if (msg.stop_reason === "refusal") {
    return { falha: `recusa do juiz (${msg.stop_details?.category || "sem categoria"})`, uso };
  }
  const texto = (msg.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  const veredito = interpretarVeredito(texto, candidato);
  if (!veredito) {
    return {
      falha: `resposta do juiz sem veredito em JSON (parou por ${msg.stop_reason || "?"})`,
      uso,
    };
  }
  return { veredito, uso, modeloQueRespondeu: msg.model || null };
}

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Julga em lote os pedidos que ainda não têm veredito.
 *
 * O estado dos lotes fica em `lotes.json`. Um lote enviado e ainda não recolhido
 * é RETOMADO, nunca reenviado: reenviar pagaria duas vezes. Pedido que já falhou
 * num lote só volta com `repetirFalhas`.
 *
 * `cliente` é o cliente do SDK (`client.messages.batches`). `enviar: false`
 * recolhe o que estiver pendente e não manda nada novo.
 */
export async function julgarEmLote({
  pasta,
  trabalho,
  juiz,
  cliente,
  enviar = true,
  repetirFalhas = false,
  intervaloMs = 60000,
  tamanhoDoLote = 10000,
  log = () => {},
  agora = () => new Date().toISOString(),
}) {
  if (juiz.provider !== "anthropic") {
    throw new Error(
      `julgamento em lote só existe para a Anthropic; o juiz ${juiz.id} é ${juiz.provider}`
    );
  }
  fs.mkdirSync(pasta, { recursive: true });
  const arqVereditos = path.join(pasta, "vereditos.jsonl");
  const arqFalhas = path.join(pasta, "falhas.jsonl");
  const arqLotes = path.join(pasta, "lotes.json");
  const lotes = fs.existsSync(arqLotes) ? JSON.parse(fs.readFileSync(arqLotes, "utf8")) : [];
  const gravarLotes = () => fs.writeFileSync(arqLotes, JSON.stringify(lotes, null, 2));
  const uso = { entrada: 0, saida: 0, vereditos: 0, falhas: 0 };

  const recolher = async (lote) => {
    for (;;) {
      const estado = await cliente.messages.batches.retrieve(lote.id);
      if (estado.processing_status === "ended") break;
      const c = estado.request_counts || {};
      log(`   lote ${lote.id}: ${estado.processing_status}, ${c.processing ?? "?"} na fila`);
      await dormir(intervaloMs);
    }
    const chaveDe = new Map(lote.pedidos.map((p) => [p.custom_id, p]));
    for await (const resultado of await cliente.messages.batches.results(lote.id)) {
      const p = chaveDe.get(resultado.custom_id);
      if (!p) continue;
      const lido = lerResultadoDeLote(resultado, p.candidato);
      uso.entrada += lido.uso?.entrada || 0;
      uso.saida += lido.uso?.saida || 0;
      const base = { chave: p.chave, problema: p.problemaKey, candidato: p.candidato };
      const cauda = {
        juiz: juiz.id,
        modo: "lote",
        lote: lote.id,
        uso: lido.uso || null,
        em: agora(),
      };
      if (lido.veredito) {
        uso.vereditos++;
        anexarLinha(arqVereditos, {
          ...base,
          valid: lido.veredito.valid,
          category: lido.veredito.category,
          misconceptionName: lido.veredito.misconceptionName,
          reason: lido.veredito.reason,
          modelo: lido.modeloQueRespondeu,
          ...cauda,
        });
      } else {
        uso.falhas++;
        anexarLinha(arqFalhas, { ...base, motivo: lido.falha, ...cauda });
      }
    }
    lote.estado = "recolhido";
    lote.recolhidoEm = agora();
    gravarLotes();
  };

  // 1) o que ficou enviado numa execução anterior
  for (const lote of lotes.filter((l) => l.estado === "enviado")) {
    log(`   retomando o lote ${lote.id} (${lote.pedidos.length} pedidos)`);
    await recolher(lote);
  }

  // 2) o que ainda falta
  const feitos = lerLinhas(arqVereditos);
  const falhos = lerLinhas(arqFalhas);
  const faltam = trabalho.pedidos.filter(
    (p) => !feitos.has(p.chave) && (repetirFalhas || !falhos.has(p.chave))
  );
  if (enviar) {
    for (let i = 0; i < faltam.length; i += tamanhoDoLote) {
      const fatia = faltam.slice(i, i + tamanhoDoLote);
      const numeracao = lotes.length + 1;
      const pedidos = fatia.map((p, k) => ({ ...p, custom_id: `l${numeracao}-${k}` }));
      const criado = await cliente.messages.batches.create({
        requests: pedidos.map((p) =>
          pedidoDeLote(p, trabalho.problemas.get(p.problemaKey), juiz, p.custom_id)
        ),
      });
      const lote = { id: criado.id, estado: "enviado", enviadoEm: agora(), pedidos };
      lotes.push(lote);
      // Gravado ANTES de esperar: se o processo cair, a próxima execução retoma
      // este lote em vez de mandar (e pagar) outro.
      gravarLotes();
      log(`   lote ${lote.id} enviado com ${pedidos.length} pedidos`);
      await recolher(lote);
    }
  }

  const depois = lerLinhas(arqVereditos);
  return {
    ...uso,
    custoEstimadoUSD: custoUSD(juiz, uso.entrada, uso.saida, 0.5),
    pedidos: trabalho.pedidos.length,
    comVeredito: trabalho.pedidos.filter((p) => depois.has(p.chave)).length,
    enviados: enviar ? faltam.length : 0,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Julgamento AO VIVO: uma chamada por pedido, com `chamar` injetado.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Julga ao vivo os pedidos que ainda não têm veredito.
 *
 * `chamar(pedido, reg)` devolve `{ veredito }` ou `{ falha }`. O roteiro passa a
 * chamada de verdade (com o modelo reserva detectado e descartado); o teste passa
 * um juiz de mentira. `custoAteAqui()` devolve o gasto estimado desta execução, e
 * a fila para de abrir pedido novo quando ele chega ao teto.
 */
export async function julgarAoVivo({
  pasta,
  trabalho,
  juiz,
  chamar,
  paralelo = 8,
  limite = null,
  tetoUSD = Infinity,
  custoAteAqui = () => 0,
  repetirFalhas = false,
  log = () => {},
  agora = () => new Date().toISOString(),
}) {
  fs.mkdirSync(pasta, { recursive: true });
  const arqVereditos = path.join(pasta, "vereditos.jsonl");
  const arqFalhas = path.join(pasta, "falhas.jsonl");
  const feitos = lerLinhas(arqVereditos);
  const falhos = lerLinhas(arqFalhas);
  let fila = trabalho.pedidos.filter(
    (p) => !feitos.has(p.chave) && (repetirFalhas || !falhos.has(p.chave))
  );
  if (Number.isFinite(limite) && limite !== null) fila = fila.slice(0, limite);

  const conta = { vereditos: 0, falhas: 0, parouNoTeto: false };
  let proximo = 0;
  const trabalhador = async () => {
    for (;;) {
      if (custoAteAqui() >= tetoUSD) {
        conta.parouNoTeto = true;
        return;
      }
      const i = proximo++;
      if (i >= fila.length) return;
      const p = fila[i];
      const reg = trabalho.problemas.get(p.problemaKey);
      let r;
      try {
        r = await chamar(p, reg);
      } catch (err) {
        r = { falha: `erro do juiz: ${err.message}`.slice(0, 200) };
      }
      const base = { chave: p.chave, problema: p.problemaKey, candidato: p.candidato };
      const cauda = { juiz: juiz.id, modo: "ao-vivo", em: agora() };
      if (r?.veredito) {
        conta.vereditos++;
        anexarLinha(arqVereditos, {
          ...base,
          valid: r.veredito.valid,
          category: r.veredito.category,
          misconceptionName: r.veredito.misconceptionName,
          reason: r.veredito.reason,
          ...cauda,
        });
      } else {
        conta.falhas++;
        anexarLinha(arqFalhas, { ...base, motivo: r?.falha || "sem resposta", ...cauda });
      }
      const feitosAgora = conta.vereditos + conta.falhas;
      if (feitosAgora % 50 === 0) {
        log(`   ${feitosAgora}/${fila.length} julgados · US$ ${custoAteAqui().toFixed(2)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, paralelo) }, trabalhador));

  const depois = lerLinhas(arqVereditos);
  return {
    ...conta,
    naFila: fila.length,
    pedidos: trabalho.pedidos.length,
    comVeredito: trabalho.pedidos.filter((p) => depois.has(p.chave)).length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Análise: do arquivo de vereditos para o Q5 de cada modelo.
// ─────────────────────────────────────────────────────────────────────────────

const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);

/**
 * Os julgamentos de UM modelo em UM problema, no formato do juiz embutido
 * (`julgarProblema`): o veredito cru do modelo e o veredito com a guarda por
 * âncora da Emenda 2.3.
 */
export function julgamentosDoProblema(reg, modelo, vereditos) {
  const itens = reg.porModelo.get(modelo) || [];
  const julgamentos = [];
  const naoJulgados = [];
  for (const it of itens) {
    const v = vereditos.get(chaveDoVeredito(reg.key, it.candidate));
    if (!v || typeof v.valid !== "boolean") {
      naoJulgados.push({ ...it, motivo: "sem veredito" });
      continue;
    }
    const guardaDisparou = guardaAncora(it.candidate, reg.respostaCorreta);
    julgamentos.push({
      ...it,
      cru: { valid: v.valid === true, category: v.category, reason: v.reason },
      valid: guardaDisparou ? false : v.valid === true,
      category: guardaDisparou ? "na_verdade_correta" : v.category,
      guardaDisparou,
    });
  }
  const extras = julgamentos.filter((j) => j.source === "robo-extra");
  return {
    key: reg.key,
    julgamentos,
    naoJulgados,
    extras: { k: extras.filter((j) => j.valid).length, n: extras.length },
  };
}

/**
 * Q5 de cada modelo: taxa POOLED dos erros extras julgados válidos, com IC de
 * Wilson (Emenda 1.1). Item sem veredito fica fora do denominador e é contado.
 */
export function q5PorModelo(trabalho, vereditos) {
  const linhas = [];
  for (const modelo of trabalho.modelos) {
    const porProblema = [];
    let naoJulgados = 0;
    for (const reg of trabalho.problemas.values()) {
      if (!reg.porModelo.has(modelo)) continue;
      const j = julgamentosDoProblema(reg, modelo, vereditos);
      naoJulgados += j.naoJulgados.filter((x) => x.source === "robo-extra").length;
      porProblema.push({ key: reg.key, k: j.extras.k, n: j.extras.n });
    }
    const k = porProblema.reduce((s, p) => s + p.k, 0);
    const n = porProblema.reduce((s, p) => s + p.n, 0);
    linhas.push({
      modelo,
      problemas: porProblema.length,
      extrasJulgados: n,
      extrasValidos: k,
      q5: n ? wilsonCI(k, n) : null,
      validosPorProblema: porProblema.length ? r3(k / porProblema.length) : null,
      extrasNaoJulgados: naoJulgados,
      porProblema,
    });
  }
  return linhas;
}

/**
 * A validade do juiz, medida nos controles de cada problema: os erros do próprio
 * especialista (deve aprovar) e os quatro distratores (deve rejeitar). Cada
 * controle conta uma vez por problema, não uma vez por modelo.
 *
 * Regra de leitura fixada na Emenda 8: o Q5 de um juiz só é lido como resultado
 * se ele, sozinho, rejeitar pelo menos 90% dos distratores que a guarda não
 * cobre (absurdo e impossível) e aprovar pelo menos 50% dos erros do especialista.
 */
export const LIMIAR_DO_JUIZ = Object.freeze({ rejeicaoSemGuarda: 0.9, aprovacaoEspecialista: 0.5 });

export function validadeDoJuizNaCampanha(trabalho, vereditos) {
  const porFonte = {};
  let semVeredito = 0;
  for (const reg of trabalho.problemas.values()) {
    const controles = montarItens({
      extrasRobo: [],
      conceituaisEspecialista: reg.conceituais,
      respostaCorreta: reg.respostaCorreta,
    });
    for (const it of controles) {
      const v = vereditos.get(chaveDoVeredito(reg.key, it.candidate));
      if (!v || typeof v.valid !== "boolean") {
        semVeredito++;
        continue;
      }
      const guarda = guardaAncora(it.candidate, reg.respostaCorreta);
      const b = (porFonte[it.source] ||= { n: 0, validoCru: 0, validoComGuarda: 0 });
      b.n++;
      if (v.valid) b.validoCru++;
      if (v.valid && !guarda) b.validoComGuarda++;
    }
  }
  const soma = (fontes, campo) => fontes.reduce((s, f) => s + (porFonte[f]?.[campo] || 0), 0);
  const dist = Object.keys(porFonte).filter((f) => f.startsWith("distrator"));
  const semGuarda = ["distrator-absurdo", "distrator-impossivel"];
  const nDist = soma(dist, "n");
  const nSem = soma(semGuarda, "n");
  const esp = porFonte.especialista || { n: 0, validoCru: 0, validoComGuarda: 0 };
  const rejeicaoSemGuarda = wilsonCI(nSem - soma(semGuarda, "validoCru"), nSem);
  const aprovacaoEspecialista = wilsonCI(esp.validoComGuarda, esp.n);
  return {
    porFonte,
    controlesSemVeredito: semVeredito,
    rejeicaoDistratoresSozinho: wilsonCI(nDist - soma(dist, "validoCru"), nDist),
    rejeicaoDistratoresComGuarda: wilsonCI(nDist - soma(dist, "validoComGuarda"), nDist),
    rejeicaoAbsurdoEImpossivel: rejeicaoSemGuarda,
    fronteiraFina: porFonte["distrator-equivalente"]
      ? wilsonCI(
          porFonte["distrator-equivalente"].n - porFonte["distrator-equivalente"].validoCru,
          porFonte["distrator-equivalente"].n
        )
      : null,
    aprovacaoEspecialista,
    passaNoLimiar:
      nSem > 0 && esp.n > 0
        ? rejeicaoSemGuarda.p >= LIMIAR_DO_JUIZ.rejeicaoSemGuarda &&
          aprovacaoEspecialista.p >= LIMIAR_DO_JUIZ.aprovacaoEspecialista
        : null,
  };
}

/** Reamostragem dos problemas (com reposição), com semente fixa. */
function reamostrar(chaves, estatistica, { iterations = 10000, seed = 42 } = {}) {
  const rng = mulberry32(seed);
  const valores = [];
  for (let b = 0; b < iterations; b++) {
    const amostra = [];
    for (let i = 0; i < chaves.length; i++) amostra.push(chaves[Math.floor(rng() * chaves.length)]);
    const v = estatistica(amostra);
    if (Number.isFinite(v)) valores.push(v);
  }
  valores.sort((a, b) => a - b);
  return valores.length
    ? { li: percentile(valores, 0.025), ls: percentile(valores, 0.975) }
    : { li: null, ls: null };
}

/**
 * Diferença das taxas pooled de dois modelos, A menos B, só nos problemas que os
 * dois mediram, com intervalo de 95% por reamostragem dos problemas.
 */
export function diferencaDeQ5(linhaA, linhaB, opts = {}) {
  const a = new Map(linhaA.porProblema.map((p) => [p.key, p]));
  const b = new Map(linhaB.porProblema.map((p) => [p.key, p]));
  const comuns = [...a.keys()].filter((k) => b.has(k)).sort();
  const taxa = (m, chaves) => {
    let k = 0;
    let n = 0;
    for (const c of chaves) {
      k += m.get(c).k;
      n += m.get(c).n;
    }
    return n ? k / n : NaN;
  };
  const dif = (chaves) => taxa(a, chaves) - taxa(b, chaves);
  if (!comuns.length) return { problemasEmComum: 0, dif: null, li: null, ls: null };
  const ic = reamostrar(comuns, dif, opts);
  return {
    problemasEmComum: comuns.length,
    taxaA: r3(taxa(a, comuns)),
    taxaB: r3(taxa(b, comuns)),
    dif: r3(dif(comuns)),
    li: r3(ic.li),
    ls: r3(ic.ls),
  };
}

/**
 * Concordância entre dois juízes nos itens que os dois julgaram, e a checagem de
 * favorecimento de família (Emenda 8).
 *
 * `familiaSuspeita` é a família do juiz A. Entre os erros extras, cada item é
 * classificado por QUEM o propôs: só modelos dessa família, só de outras, ou os
 * dois. A estatística é a diferença de diferenças
 *
 *   (A aprova os da família − A aprova os de fora) − (B aprova os da família − B aprova os de fora)
 *
 * Se o juiz A favorece a própria família, ela sai positiva. O juiz B, de outra
 * família, é a régua: desconta o caso de os erros da família serem de fato melhores.
 */
export function concordanciaEntreJuizes(trabalho, vereditosA, vereditosB, opts = {}) {
  const { familiaSuspeita = "anthropic", familiaDe = familiaDoGerador } = opts;
  const itens = [];
  for (const reg of trabalho.problemas.values()) {
    for (const [candidato, c] of reg.candidatos) {
      const chave = chaveDoVeredito(reg.key, candidato);
      const a = vereditosA.get(chave);
      const b = vereditosB.get(chave);
      if (typeof a?.valid !== "boolean" || typeof b?.valid !== "boolean") continue;
      const controle = [...c.fontes].find((f) => f !== "robo-extra") || null;
      let origem = null;
      if (c.proponentes.size) {
        const fam = [...c.proponentes].map((m) => familiaDe(m) === familiaSuspeita);
        origem = fam.every(Boolean) ? "familia" : fam.some(Boolean) ? "mista" : "fora";
      }
      itens.push({
        problema: reg.key,
        classe: c.proponentes.size ? "robo-extra" : controle,
        origem,
        a: a.valid,
        b: b.valid,
      });
    }
  }

  const kappaDe = (lista) => {
    const n = lista.length;
    if (!n) return NaN;
    const acordo = lista.filter((x) => x.a === x.b).length / n;
    const pa = lista.filter((x) => x.a).length / n;
    const pb = lista.filter((x) => x.b).length / n;
    const acaso = pa * pb + (1 - pa) * (1 - pb);
    return acaso === 1 ? NaN : (acordo - acaso) / (1 - acaso);
  };
  const taxa = (lista, quem) =>
    lista.length ? lista.filter((x) => x[quem]).length / lista.length : NaN;
  const did = (lista) => {
    const fam = lista.filter((x) => x.origem === "familia");
    const fora = lista.filter((x) => x.origem === "fora");
    return taxa(fam, "a") - taxa(fora, "a") - (taxa(fam, "b") - taxa(fora, "b"));
  };

  const porProblema = new Map();
  for (const it of itens) {
    if (!porProblema.has(it.problema)) porProblema.set(it.problema, []);
    porProblema.get(it.problema).push(it);
  }
  const chaves = [...porProblema.keys()].sort();
  const juntar = (amostra) => amostra.flatMap((k) => porProblema.get(k));
  const icKappa = reamostrar(chaves, (am) => kappaDe(juntar(am)), opts);
  const icDid = reamostrar(chaves, (am) => did(juntar(am)), opts);

  const extras = itens.filter((x) => x.classe === "robo-extra");
  const porOrigem = {};
  for (const o of ["familia", "fora", "mista"]) {
    const l = extras.filter((x) => x.origem === o);
    porOrigem[o] = { n: l.length, aprovaA: r3(taxa(l, "a")), aprovaB: r3(taxa(l, "b")) };
  }
  const porClasse = {};
  for (const it of itens) {
    const c = (porClasse[it.classe] ||= { n: 0, acordo: 0, aprovaA: 0, aprovaB: 0 });
    c.n++;
    if (it.a === it.b) c.acordo++;
    if (it.a) c.aprovaA++;
    if (it.b) c.aprovaB++;
  }
  return {
    itens: itens.length,
    problemas: chaves.length,
    acordo: r3(itens.filter((x) => x.a === x.b).length / (itens.length || NaN)),
    kappa: r3(kappaDe(itens)),
    kappaIC: { li: r3(icKappa.li), ls: r3(icKappa.ls) },
    tabela: {
      ambosValido: itens.filter((x) => x.a && x.b).length,
      soA: itens.filter((x) => x.a && !x.b).length,
      soB: itens.filter((x) => !x.a && x.b).length,
      nenhum: itens.filter((x) => !x.a && !x.b).length,
    },
    porClasse,
    porOrigem,
    favorecimento: { did: r3(did(itens)), li: r3(icDid.li), ls: r3(icDid.ls) },
  };
}
