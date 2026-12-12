#!/usr/bin/env node
/**
 * julgar-campanha.mjs — julga o Q5 de uma campanha que rodou sem o juiz (Emenda 8).
 *
 * Lê os arquivos de grupo de uma pasta de campanha, monta a lista do que o juiz
 * tem de responder (uma pergunta por problema e resposta errada escrita) e grava
 * os vereditos em `<pasta>/juiz/<id do juiz>/`. Não gera grafo nenhum e não toca
 * nos arquivos de grupo, que têm o SHA-256 registrado no manifesto da campanha.
 *
 * Sem `--executar` só mostra o plano. Nada é chamado nem gasto.
 *
 *   node julgar-campanha.mjs <pasta> --juiz opus-5.5
 *   node julgar-campanha.mjs <pasta> --juiz opus-5.5 --ensaio 50 --executar \
 *        --teto-usd 2 --chave-anthropic-em <arquivo>
 *   node julgar-campanha.mjs <pasta> --juiz opus-5.5 --executar --teto-usd 30 \
 *        --custo-por-veredito 0.004 --chave-anthropic-em <arquivo>
 *   node julgar-campanha.mjs <pasta> --juiz glm-4.5-raciocinando --so-amostra \
 *        --executar --teto-usd 6.5 --chave-em <arquivo>
 *
 * Opções:
 *   --juiz <id>              opus-5.5 | glm-4.5-raciocinando | glm-4.5
 *   --modo <ao-vivo|lote>    padrão: lote na Anthropic (metade do preço), ao vivo no resto
 *   --so-amostra             só os problemas da sondagem (os que rodaram por sorteio)
 *   --ensaio <N>             julga N pedidos espalhados, ao vivo, numa pasta à parte
 *   --teto-usd <X>           teto de custo desta execução (obrigatório com --executar)
 *   --custo-por-veredito <X> custo medido no ensaio, para conferir o lote contra o teto
 *   --paralelo <N>           chamadas ao vivo ao mesmo tempo (padrão 8)
 *   --repetir-falhas         pede de novo o que já falhou
 *   --so-recolher            lote: recolhe o que está pendente e não envia nada novo
 *   --intervalo-s <N>        lote: segundos entre consultas (padrão 60)
 *   --chave-em <arquivo>     arquivo que contém só a chave da OpenRouter
 *   --chave-anthropic-em <arquivo>  arquivo que contém só a chave da Anthropic
 *   --permitir-sujo          aceita rodar com mudança não gravada no código
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const VALOR = new Set([
  "--juiz",
  "--modo",
  "--ensaio",
  "--teto-usd",
  "--custo-por-veredito",
  "--paralelo",
  "--intervalo-s",
  "--chave-em",
  "--chave-anthropic-em",
]);

export function lerOpcoes(argv) {
  const o = {
    pasta: null,
    juiz: null,
    modo: null,
    soAmostra: false,
    ensaio: null,
    executar: false,
    tetoUSD: null,
    custoPorVeredito: null,
    paralelo: 8,
    repetirFalhas: false,
    soRecolher: false,
    intervaloS: 60,
    chaveEm: null,
    chaveAnthropicEm: null,
    permitirSujo: false,
  };
  const num = (v, nome) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${nome} pede um número, veio "${v}"`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      if (o.pasta) throw new Error(`sobrou um argumento: ${a}`);
      o.pasta = a;
      continue;
    }
    const v = VALOR.has(a) ? argv[++i] : null;
    if (VALOR.has(a) && (v === undefined || v === null)) throw new Error(`${a} pede um valor`);
    if (a === "--juiz") o.juiz = v;
    else if (a === "--modo") o.modo = v;
    else if (a === "--so-amostra") o.soAmostra = true;
    else if (a === "--ensaio") o.ensaio = num(v, a);
    else if (a === "--executar") o.executar = true;
    else if (a === "--teto-usd") o.tetoUSD = num(v, a);
    else if (a === "--custo-por-veredito") o.custoPorVeredito = num(v, a);
    else if (a === "--paralelo") o.paralelo = num(v, a);
    else if (a === "--repetir-falhas") o.repetirFalhas = true;
    else if (a === "--so-recolher") o.soRecolher = true;
    else if (a === "--intervalo-s") o.intervaloS = num(v, a);
    else if (a === "--chave-em") o.chaveEm = v;
    else if (a === "--chave-anthropic-em") o.chaveAnthropicEm = v;
    else if (a === "--permitir-sujo") o.permitirSujo = true;
    else throw new Error(`opção desconhecida: ${a}`);
  }
  if (o.modo && !["ao-vivo", "lote"].includes(o.modo)) {
    throw new Error(`--modo aceita ao-vivo ou lote, veio "${o.modo}"`);
  }
  return o;
}

/** Pedidos espalhados pela lista (que é ordenada por pacote e problema). */
export function espalhar(pedidos, n) {
  if (!(n > 0) || n >= pedidos.length) return pedidos.slice();
  const passo = pedidos.length / n;
  return Array.from({ length: n }, (_, i) => pedidos[Math.floor(i * passo)]);
}

/**
 * O que impede a execução. Lista vazia = pode rodar. Tudo aqui é conferido ANTES
 * de qualquer chamada paga.
 */
export function impedimentos(o, { juiz, modo, faltam, codigo, temChave }) {
  const p = [];
  if (!juiz) p.push(`juiz desconhecido: ${o.juiz}`);
  if (o.tetoUSD === null) p.push("falta --teto-usd: sem teto não rodo");
  if (juiz && !temChave) {
    p.push(
      juiz.provider === "anthropic"
        ? "falta a chave da Anthropic (--chave-anthropic-em ou ANTHROPIC_API_KEY)"
        : "falta a chave da OpenRouter (--chave-em ou OPENROUTER_API_KEY)"
    );
  }
  if (codigo?.sujo && !o.permitirSujo) {
    p.push(
      "há mudança não gravada no código: grave antes, para o manifesto dizer com que versão rodou"
    );
  }
  if (juiz && modo === "lote" && juiz.provider !== "anthropic") {
    p.push(`o modo em lote só existe na Anthropic; o juiz ${juiz.id} é da ${juiz.provider}`);
  }
  if (modo === "lote" && !o.soRecolher && faltam > 0) {
    if (o.custoPorVeredito === null) {
      p.push("lote sem --custo-por-veredito: rode o --ensaio antes e passe o custo medido");
    } else if (o.tetoUSD !== null && faltam * o.custoPorVeredito > o.tetoUSD) {
      p.push(
        `o lote previsto (${faltam} vereditos a US$ ${o.custoPorVeredito} = US$ ${(faltam * o.custoPorVeredito).toFixed(2)}) passa do teto de US$ ${o.tetoUSD}`
      );
    }
  }
  return p;
}

async function main() {
  const o = lerOpcoes(process.argv.slice(2));
  if (!o.pasta || !o.juiz) {
    console.error("uso: node julgar-campanha.mjs <pasta da campanha> --juiz <id> [opções]");
    process.exit(2);
  }
  const { JUIZES, lerGrupos, montarTrabalho, lerLinhas, julgarEmLote, julgarAoVivo, custoUSD } =
    await import("./src/juiz-posterior.mjs");
  const { versaoDoCodigo } = await import("./src/run.js");

  const juiz = JUIZES[o.juiz];
  const pasta = path.resolve(o.pasta);
  const grupos = lerGrupos(pasta);
  if (!grupos.length) throw new Error(`nenhum arquivo de grupo em ${pasta}`);
  const trabalho = montarTrabalho(grupos, { soAmostra: o.soAmostra });
  const codigo = versaoDoCodigo();
  const modo = o.ensaio
    ? "ao-vivo"
    : o.modo || (juiz?.provider === "anthropic" ? "lote" : "ao-vivo");
  const pastaDoJuiz = path.join(pasta, "juiz", o.juiz, ...(o.ensaio ? ["ensaio"] : []));
  if (o.ensaio) trabalho.pedidos = espalhar(trabalho.pedidos, o.ensaio);

  const feitos = lerLinhas(path.join(pastaDoJuiz, "vereditos.jsonl"));
  const falhos = lerLinhas(path.join(pastaDoJuiz, "falhas.jsonl"));
  const faltam = trabalho.pedidos.filter(
    (p) => !feitos.has(p.chave) && (o.repetirFalhas || !falhos.has(p.chave))
  ).length;
  const porFonte = {};
  for (const reg of trabalho.problemas.values()) {
    for (const c of reg.candidatos.values()) {
      const f = c.proponentes.size ? "erros extras dos modelos" : [...c.fontes][0];
      porFonte[f] = (porFonte[f] || 0) + 1;
    }
  }

  console.log(`\nJUIZ DO Q5 — ${juiz ? juiz.rotulo : o.juiz}${o.ensaio ? "  ·  ENSAIO" : ""}`);
  console.log(
    `código: ${codigo.commit?.slice(0, 8) || "?"} (${codigo.branch || "?"})${codigo.sujo ? " · COM MUDANÇA NÃO GRAVADA" : ""}`
  );
  console.log(`campanha: ${pasta}`);
  console.log(
    `   ${grupos.length} grupos · ${trabalho.modelos.length} modelos · ${trabalho.problemas.size} problemas${o.soAmostra ? " (só a sondagem)" : ""}`
  );
  if (!o.ensaio) {
    for (const [f, n] of Object.entries(porFonte).sort())
      console.log(`   ${String(n).padStart(6)}  ${f}`);
  }
  console.log(
    `   ${trabalho.pedidos.length} vereditos a dar · ${trabalho.pedidos.length - faltam} já dados ou falhos · ${faltam} na fila`
  );
  console.log(`   modo: ${modo}${o.tetoUSD !== null ? ` · teto US$ ${o.tetoUSD}` : ""}\n`);

  if (!o.executar) {
    console.log(
      "Nada foi executado nem gasto. Para rodar, acrescente --executar, --teto-usd e a chave.\n"
    );
    return;
  }

  // A chave: do ambiente ou de um arquivo que contém só ela. Vale só para ESTE
  // processo e nunca é impressa.
  if (!process.env.OPENROUTER_API_KEY && o.chaveEm) {
    process.env.OPENROUTER_API_KEY = fs.readFileSync(o.chaveEm, "utf8").trim();
  }
  if (!process.env.ANTHROPIC_API_KEY && o.chaveAnthropicEm) {
    process.env.ANTHROPIC_API_KEY = fs.readFileSync(o.chaveAnthropicEm, "utf8").trim();
  }
  const temChave =
    juiz?.provider === "anthropic"
      ? !!process.env.ANTHROPIC_API_KEY
      : !!process.env.OPENROUTER_API_KEY;
  const problemas = impedimentos(o, { juiz, modo, faltam, codigo, temChave });
  if (problemas.length) {
    console.error("Não vou rodar:\n" + problemas.map((p) => `  - ${p}`).join("\n") + "\n");
    process.exit(1);
  }

  fs.mkdirSync(pastaDoJuiz, { recursive: true });
  const arqManifesto = path.join(pastaDoJuiz, "MANIFESTO.json");
  const manifesto = fs.existsSync(arqManifesto)
    ? JSON.parse(fs.readFileSync(arqManifesto, "utf8"))
    : { juiz, campanha: path.basename(pasta), soAmostra: o.soAmostra, execucoes: [] };
  manifesto.grupos = grupos.map((g) => ({ arquivo: g.arquivo, sha256: g.sha256 }));
  manifesto.pedidos = trabalho.pedidos.length;

  const log = (m) => console.log(m);
  const execucao = { em: new Date().toISOString(), modo, codigo, naFila: faltam };
  let resumo;

  if (modo === "lote") {
    const { ChatAnthropicDireto } = await import("../../agents/anthropic-client.js");
    const cliente = new ChatAnthropicDireto({
      model: juiz.model,
      apiKey: process.env.ANTHROPIC_API_KEY,
    }).client;
    resumo = await julgarEmLote({
      pasta: pastaDoJuiz,
      trabalho,
      juiz,
      cliente,
      enviar: !o.soRecolher,
      repetirFalhas: o.repetirFalhas,
      intervaloMs: o.intervaloS * 1000,
      log,
    });
    execucao.uso = { entrada: resumo.entrada, saida: resumo.saida };
    execucao.custoEstimadoUSD = Math.round(resumo.custoEstimadoUSD * 10000) / 10000;
  } else {
    const { createLLM, callLLM, getFallbacks, resetFallbackSignals } =
      await import("../../agents/pipeline-core.js");
    const { runWithRequestContext } = await import("../../agents/config/request-context.js");
    const { getUsageTotals } = await import("../../lib/llm/cost-tracker.js");
    const { configDoJuiz, mensagensDoJuiz, interpretarVeredito } = await import("./src/judge.js");
    const { consultarChave } = await import("./rodar-campanha.mjs");

    const noInicio = getUsageTotals();
    const custoAteAqui = () => getUsageTotals().totalCostUSD - noInicio.totalCostUSD;
    const naChegada =
      juiz.provider === "openrouter" ? await consultarChave(process.env.OPENROUTER_API_KEY) : null;

    const chamar = async (p, reg) => {
      const sessao = `juiz-posterior:${juiz.id}:${crypto.createHash("sha256").update(p.chave).digest("hex").slice(0, 16)}`;
      resetFallbackSignals(sessao);
      const { system, user } = mensagensDoJuiz(
        reg.problema,
        reg.respostaCorreta,
        p.candidato,
        reg.contextoInterface
      );
      let raw;
      try {
        // O piso de tempo vale para a chamada inteira: sem ele, o limite de 150 s
        // do produto corta o juiz que raciocina e a resposta vem do modelo reserva.
        raw = await runWithRequestContext({ hardTimeoutFloorMs: juiz.tempoLimiteMs || 0 }, () =>
          callLLM(createLLM(configDoJuiz({ juiz })), system, user, {
            agent: "eval_judge_ctx",
            sessionId: sessao,
          })
        );
      } catch (err) {
        resetFallbackSignals(sessao);
        return { falha: `erro do juiz: ${err.message}`.slice(0, 200) };
      }
      const veioDoReserva = getFallbacks(sessao).length > 0;
      resetFallbackSignals(sessao);
      if (veioDoReserva) {
        return {
          falha:
            "o juiz declarado não respondeu; a resposta veio do modelo reserva e foi descartada",
        };
      }
      const veredito = interpretarVeredito(raw, p.candidato);
      return veredito ? { veredito } : { falha: "resposta do juiz sem veredito em JSON" };
    };

    resumo = await julgarAoVivo({
      pasta: pastaDoJuiz,
      trabalho,
      juiz,
      chamar,
      paralelo: o.paralelo,
      tetoUSD: o.tetoUSD,
      custoAteAqui,
      repetirFalhas: o.repetirFalhas,
      log,
    });
    const noFim = getUsageTotals();
    const doJuiz = noFim.byModel?.[juiz.model] || {};
    const antes = noInicio.byModel?.[juiz.model] || {};
    execucao.uso = {
      chamadas: (doJuiz.calls || 0) - (antes.calls || 0),
      entrada: (doJuiz.promptTokens || 0) - (antes.promptTokens || 0),
      saida: (doJuiz.completionTokens || 0) - (antes.completionTokens || 0),
    };
    execucao.custoEstimadoUSD =
      Math.round(custoUSD(juiz, execucao.uso.entrada, execucao.uso.saida) * 10000) / 10000;
    // Outros modelos só aparecem se o reserva entrou; o custo deles fica à vista.
    execucao.custoDeTodosOsModelosUSD = Math.round(custoAteAqui() * 10000) / 10000;
    if (naChegada && naChegada.usado !== null) {
      const naSaida = await consultarChave(process.env.OPENROUTER_API_KEY);
      if (naSaida.usado !== null) {
        execucao.custoRealUSD = Math.round((naSaida.usado - naChegada.usado) * 10000) / 10000;
      }
    }
    if (resumo.parouNoTeto)
      console.log(`\n   PAROU NO TETO de US$ ${o.tetoUSD}. O que foi julgado está guardado.`);
  }

  execucao.vereditos = resumo.vereditos;
  execucao.falhas = resumo.falhas;
  manifesto.execucoes.push(execucao);
  manifesto.comVeredito = resumo.comVeredito;
  const arqVereditos = path.join(pastaDoJuiz, "vereditos.jsonl");
  manifesto.vereditosSha256 = fs.existsSync(arqVereditos)
    ? crypto.createHash("sha256").update(fs.readFileSync(arqVereditos)).digest("hex")
    : null;
  fs.writeFileSync(arqManifesto, JSON.stringify(manifesto, null, 2));

  const custo = execucao.custoRealUSD ?? execucao.custoEstimadoUSD ?? 0;
  const porVeredito =
    resumo.vereditos + resumo.falhas ? custo / (resumo.vereditos + resumo.falhas) : 0;
  console.log(
    `\n${resumo.vereditos} vereditos e ${resumo.falhas} falhas nesta execução · ${resumo.comVeredito} de ${resumo.pedidos} com veredito`
  );
  console.log(
    `custo: US$ ${custo.toFixed(4)} (${execucao.custoRealUSD !== undefined ? "cobrado pelo provedor" : "estimado pelos tokens"}) · US$ ${porVeredito.toFixed(5)} por pedido`
  );
  console.log(`guardado em ${pastaDoJuiz}\n`);
  if (resumo.parouNoTeto) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
