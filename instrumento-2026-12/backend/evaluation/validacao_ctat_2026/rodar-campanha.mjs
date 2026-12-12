#!/usr/bin/env node
/**
 * rodar-campanha.mjs — roda a campanha inteira, um grupo depois do outro, e
 * guarda o resultado bruto de cada grupo num lugar que não se perde.
 *
 * Por que isto existe. A campanha de 24/08/2026 foi rodada por um script que
 * nunca foi versionado, e custou duas coisas que o artigo teve de declarar como
 * limitação:
 *   - dois grupos (8.12 e 6.17 com tela) tiveram o resultado por problema
 *     SOBRESCRITO, porque o executor gravava todos os grupos de um pacote e
 *     modelo no mesmo arquivo;
 *   - os 44 MB de resultado bruto ficaram numa pasta fora do controle de versão
 *     de uma única máquina, e não havia registro de qual versão do código rodou.
 * Este roteiro é versionado, não deixa um grupo escrever por cima de outro, copia
 * cada resultado para uma pasta de destino fora do repositório assim que o grupo
 * termina, e grava um manifesto com hash, versão do código e uso de cada grupo.
 *
 * O DESENHO é o de 24/08, sem tirar nem pôr: seis pacotes com e sem o bloco de
 * interface no prompt (gemini-2.5-flash-lite), o 8.12 com tela no modelo forte
 * (qwen3-max) e os três pacotes fora do desenho. O que muda é o instrumento, que
 * agora é o da Emenda 6.
 *
 * DOIS PLANOS (`--plano`):
 *   - `agosto` (padrão): o desenho de 24/08 acima;
 *   - `equivalentes` (Emenda 7): compara modelos equivalentes entre si. Quatro
 *     modelos pequenos nos seis pacotes inteiros, com três réplicas, e dois
 *     modelos de topo numa amostra sorteada por pacote, com uma réplica.
 *
 * NADA É GASTO SEM `--executar`. Sem a opção, o roteiro só mostra o plano e
 * confere o corpus.
 *
 * Uso:
 *   node rodar-campanha.mjs                                   # mostra o plano, não gasta
 *   node rodar-campanha.mjs --plano equivalentes              # idem, para o plano novo
 *   node rodar-campanha.mjs --executar --destino <pasta> --chave-em <arquivo com a chave>
 *   node rodar-campanha.mjs --plano equivalentes --executar --destino <pasta> \
 *        --chave-em <chave da OpenRouter> --chave-anthropic-em <chave da Anthropic>
 *   node rodar-campanha.mjs --executar --destino <pasta> --ensaio   # 1 problema, 1 réplica
 *   node rodar-campanha.mjs --executar --destino <pasta> --retomar  # continua de onde parou
 *   node rodar-campanha.mjs --so 6_18,8_12                    # só alguns pacotes
 *   node rodar-campanha.mjs --plano equivalentes --por-pacote 2     # amostra do topo: 2 por pacote
 *   node rodar-campanha.mjs --executar ... --paralelo 4       # quatro grupos ao mesmo tempo
 *   node rodar-campanha.mjs --executar ... --sem-juiz         # não julga o Q5 agora
 *   node rodar-campanha.mjs --executar ... --replicas-em-paralelo   # as réplicas de um problema juntas
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const FLASH = "gemini-flash-lite";
const QWEN = "qwen-3-max";
const SEIS = ["6_17", "6_18", "6_27", "7_12", "7_15", "8_12"];
const FORA = ["6_21", "8_11", "6_05"];

/**
 * Os 16 grupos de 24/08/2026. `controle` = sem o bloco de interface no prompt
 * (`--sem-tela`); `tela` = com ele, que é o padrão do executor.
 */
export const PLANO = Object.freeze([
  ...SEIS.flatMap((dominio) => [
    { dominio, grupo: "controle", modelo: FLASH, desenho: "dentro", flags: ["--sem-tela"] },
    { dominio, grupo: "tela", modelo: FLASH, desenho: "dentro", flags: [] },
  ]),
  { dominio: "8_12", grupo: "tela", modelo: QWEN, desenho: "dentro", flags: [] },
  ...FORA.map((dominio) => ({ dominio, grupo: "tela", modelo: FLASH, desenho: "fora", flags: [] })),
]);

// ── plano dos modelos equivalentes (Emenda 7 do pré-registro) ─────────────────
const PEQUENOS = ["gpt-6-luna", "claude-haiku-5.5", "qwen4-35b", "gemma-4-26b"];
// Opus e Neon são o par de topo; o Sonnet é o degrau do meio da escada da
// Anthropic (Haiku, Sonnet, Opus). O par vem primeiro na fila: se o teto chegar
// no meio de um pacote, o que fica de fora é o Sonnet, não metade do par.
const TOPO = ["claude-opus-5.5", "gemini-4-neon", "claude-sonnet-5.5"];

/**
 * Os grupos da comparação entre modelos equivalentes, todos com a tela.
 *
 * Bloco principal: os quatro modelos pequenos em cada pacote inteiro. Sondagem
 * do topo: os três modelos caros em `porPacote` problemas sorteados de cada
 * pacote, com uma réplica só, porque o pacote inteiro deles não cabe no
 * orçamento.
 *
 * A ORDEM importa, porque o roteiro para quando o custo chega ao teto: o bloco
 * principal vem antes do topo, e dentro de cada bloco a fila vai pacote a
 * pacote, com todos os modelos daquele pacote em seguida. Se a campanha parar
 * no meio, os modelos que se comparam entre si têm os mesmos pacotes medidos.
 */
export function planoEquivalentes({ porPacote = 3 } = {}) {
  if (!Number.isInteger(porPacote) || porPacote <= 0) {
    throw new Error("--por-pacote precisa ser um inteiro positivo");
  }
  const grupo = (dominio, modelo, extra) => ({
    dominio,
    grupo: "tela",
    modelo,
    desenho: "dentro",
    flags: [],
    ...extra,
  });
  return [
    ...SEIS.flatMap((d) => PEQUENOS.map((m) => grupo(d, m, { bloco: "principal" }))),
    ...SEIS.flatMap((d) =>
      TOPO.map((m) => grupo(d, m, { bloco: "topo", amostra: porPacote, replicas: 1 }))
    ),
  ];
}

/**
 * Os planos que o roteiro sabe rodar. `tetoUSD` é o teto padrão de cada um;
 * `ensaioPorModelo` diz se o ensaio roda um grupo de cada modelo (para medir o
 * consumo de cada um antes de gastar) ou só o primeiro grupo.
 */
export const PLANOS = Object.freeze({
  agosto: {
    titulo: "desenho de 24/08/2026",
    tetoUSD: 45,
    ensaioPorModelo: false,
    grupos: () => PLANO,
  },
  equivalentes: {
    titulo: "modelos equivalentes (Emenda 7)",
    tetoUSD: 15,
    tetoAnthropicUSD: 25,
    ensaioPorModelo: true,
    grupos: (o) => planoEquivalentes({ porPacote: o.porPacote ?? 3 }),
  },
});

/** Nome do arquivo de um grupo na pasta de destino: pacote, grupo e modelo, sempre os três. */
export const nomeDoGrupo = (g) => `${g.dominio}-${g.grupo}-${g.modelo}`;

/**
 * Onde o executor grava o resultado de um grupo (run-benchmark.mjs). Depende do
 * pacote, do modelo E do grupo: é o conserto de 27/08, e um teste garante que
 * dois grupos do plano nunca caem no mesmo arquivo.
 */
export function arquivoDoExecutor(g, { resultsDir, ensaio = false }) {
  const amostra = ensaio ? 1 : g.amostra;
  const base = amostra ? `parcial-amostra-${amostra}` : "campanha";
  const sufixo = g.flags.includes("--sem-tela") ? "--sem-tela" : "";
  return path.join(resultsDir, g.dominio, g.modelo, `${base}${sufixo}.json`);
}

/** Lê as opções da linha de comando. */
export function lerOpcoes(argv) {
  const o = {
    executar: false,
    destino: null,
    chaveEm: null,
    chaveAnthropicEm: null,
    tetoAnthropicUSD: null,
    so: null,
    grupos: null,
    modelos: null,
    plano: "agosto",
    porPacote: 3,
    paralelo: 1,
    semJuiz: false,
    replicasEmParalelo: false,
    replicas: 3,
    tetoUSD: null,
    retomar: false,
    permitirSujo: false,
    ensaio: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === "--executar") o.executar = true;
    else if (a === "--retomar") o.retomar = true;
    else if (a === "--permitir-sujo") o.permitirSujo = true;
    else if (a === "--sem-juiz") o.semJuiz = true;
    else if (a === "--replicas-em-paralelo") o.replicasEmParalelo = true;
    else if (a === "--ensaio") o.ensaio = true;
    else if (a === "--destino" && v) o.destino = path.resolve(expandirTil(argv[++i]));
    else if (a === "--chave-em" && v) o.chaveEm = path.resolve(expandirTil(argv[++i]));
    else if (a === "--chave-anthropic-em" && v)
      o.chaveAnthropicEm = path.resolve(expandirTil(argv[++i]));
    else if (a === "--teto-anthropic-usd" && v) o.tetoAnthropicUSD = Number(argv[++i]);
    else if (a === "--so" && v) o.so = argv[++i].split(",").map((x) => x.trim());
    else if (a === "--grupos" && v) o.grupos = argv[++i].split(",").map((x) => x.trim());
    else if (a === "--modelos" && v) o.modelos = argv[++i].split(",").map((x) => x.trim());
    else if (a === "--plano" && v) o.plano = argv[++i];
    else if (a === "--por-pacote" && v) o.porPacote = parseInt(argv[++i], 10);
    else if (a === "--paralelo" && v) o.paralelo = Math.max(1, parseInt(argv[++i], 10) || 1);
    else if (a === "--replicas" && v) o.replicas = Math.max(1, parseInt(argv[++i], 10));
    else if (a === "--teto-usd" && v) o.tetoUSD = Number(argv[++i]);
    else throw new Error(`opção desconhecida ou sem valor: ${a}`);
  }
  if (!PLANOS[o.plano]) {
    throw new Error(`plano desconhecido: ${o.plano}. Opções: ${Object.keys(PLANOS).join(", ")}`);
  }
  if (o.tetoUSD === null) o.tetoUSD = PLANOS[o.plano].tetoUSD;
  if (o.tetoAnthropicUSD === null) o.tetoAnthropicUSD = PLANOS[o.plano].tetoAnthropicUSD ?? 25;
  return o;
}

const expandirTil = (p) => (p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p);

/**
 * O plano filtrado pelas opções. No ensaio sobra o primeiro grupo, ou o primeiro
 * grupo DE CADA MODELO quando o plano compara modelos: o ensaio existe para medir
 * quanto cada modelo consome antes de gastar com ele.
 */
export function planejar(o) {
  const plano = PLANOS[o.plano || "agosto"];
  let grupos = plano
    .grupos(o)
    .filter(
      (g) =>
        (!o.so || o.so.includes(g.dominio)) &&
        (!o.grupos || o.grupos.includes(g.grupo)) &&
        (!o.modelos || o.modelos.includes(g.modelo))
    );
  if (o.ensaio) {
    const vistos = new Set();
    grupos = plano.ensaioPorModelo
      ? grupos.filter((g) => !vistos.has(g.modelo) && vistos.add(g.modelo))
      : grupos.slice(0, 1);
  }
  return grupos;
}

/**
 * O que o provedor diz sobre a chave: quanto já gastou e qual o limite, em dólar.
 * Devolve `null` em cada campo que a resposta não trouxer como número. É daqui
 * que sai o custo REAL de cada grupo; a tabela de preços interna só estima.
 */
export function estadoDaChave(resposta) {
  const d = resposta?.data || {};
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return { usado: num(d.usage), limite: num(d.limit), restante: num(d.limit_remaining) };
}

/**
 * Quanto do custo estimado de um grupo cai em cada saldo.
 *
 * Os modelos Claude são chamados direto na Anthropic (ids `claude-...`, sem o
 * prefixo da OpenRouter) e saem do saldo dela; todo o resto, o juiz inclusive,
 * sai da OpenRouter. A Anthropic não informa o gasto por chave comum, então a
 * parte dela é sempre ESTIMADA pelos tokens e pela tabela de preços.
 */
export function custoPorSaldo(uso) {
  const total = uso?.custoEstimadoUSD || 0;
  let anthropic = 0;
  for (const [modelo, x] of Object.entries(uso?.porModelo || {})) {
    if (modelo.startsWith("claude-")) anthropic += x?.costUSD || 0;
  }
  anthropic = Math.min(anthropic, total);
  const r4 = (x) => Math.round(x * 10000) / 10000;
  return { anthropic: r4(anthropic), openrouter: r4(total - anthropic) };
}

/** Consulta o provedor. Qualquer falha vira "não sei", nunca interrompe a campanha. */
export async function consultarChave(chave) {
  try {
    const r = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${chave}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return estadoDaChave(null);
    return estadoDaChave(await r.json());
  } catch {
    return estadoDaChave(null);
  }
}

/**
 * O que impede de gastar. Devolve a lista de motivos; vazia = pode rodar.
 * Separado do `main` para ser testado sem rodar nada.
 */
export function impedimentos(
  o,
  { resultsDir, temChave, codigo, precisaAnthropic = false, temChaveAnthropic = false }
) {
  const m = [];
  if (!o.destino)
    m.push("falta --destino <pasta>: onde o resultado bruto de cada grupo é guardado");
  else {
    const dentro = path.relative(resultsDir, o.destino);
    if (!dentro.startsWith("..") && !path.isAbsolute(dentro)) {
      m.push(
        "--destino não pode ficar dentro de results/: essa pasta é de trabalho do executor e some junto com a cópia do repositório"
      );
    }
  }
  if (!temChave) {
    m.push(
      "falta a chave: defina OPENROUTER_API_KEY no ambiente, ou passe --chave-em <arquivo que contém só a chave>"
    );
  }
  if (!Number.isFinite(o.tetoUSD) || o.tetoUSD <= 0)
    m.push("--teto-usd precisa ser um número positivo");
  if (precisaAnthropic) {
    if (!temChaveAnthropic) {
      m.push(
        "falta a chave da Anthropic: o plano tem modelo chamado direto nela. Defina ANTHROPIC_API_KEY no ambiente, ou passe --chave-anthropic-em <arquivo que contém só a chave>"
      );
    }
    if (!Number.isFinite(o.tetoAnthropicUSD) || o.tetoAnthropicUSD <= 0)
      m.push("--teto-anthropic-usd precisa ser um número positivo");
  }
  if (codigo?.sujo && !o.permitirSujo) {
    m.push(
      "há mudança não gravada no repositório: o commit registrado não descreveria o que rodou. Grave as mudanças ou passe --permitir-sujo"
    );
  }
  return m;
}

const sha256 = (arquivo) =>
  crypto.createHash("sha256").update(fs.readFileSync(arquivo)).digest("hex");

/** Roda um grupo num processo próprio, mandando a saída para a tela e para um arquivo. */
function rodarGrupo(g, o, { env, log, executor, prefixo = "" }) {
  const args = [
    executor,
    "--domain",
    g.dominio,
    "--model",
    g.modelo,
    "--replicas",
    String(o.ensaio ? 1 : (g.replicas ?? o.replicas)),
    ...g.flags,
    // No ensaio, um problema SORTEADO entre os que o corpus mede. O primeiro da
    // lista não serve: no 6.18 ele pode ser um dos dez inaptos, e o ensaio
    // terminaria sem ter chamado o modelo.
    ...(o.ensaio ? ["--amostra", "1"] : g.amostra ? ["--amostra", String(g.amostra)] : []),
    // Sem o juiz, o Q5 fica para depois: os erros extras de cada problema ficam
    // gravados no arquivo do grupo, e podem ser julgados sem gerar de novo.
    ...(o.semJuiz ? ["--skip-judge"] : []),
    ...(o.replicasEmParalelo ? ["--replicas-em-paralelo"] : []),
  ];
  return new Promise((resolve) => {
    const saida = fs.createWriteStream(log, { flags: "a" });
    const filho = spawn(process.execPath, args, { cwd: __dirname, env });
    for (const fluxo of [filho.stdout, filho.stderr]) {
      fluxo.on("data", (d) => {
        saida.write(d);
        // na tela, só as linhas do executor: o log estruturado dos agentes fica no arquivo
        const texto = String(d)
          .split("\n")
          .filter((l) => l.trim() && !l.startsWith('{"level"'))
          .map((l) => prefixo + l)
          .join("\n");
        if (texto) console.log(texto);
      });
    }
    filho.on("close", (codigo) => saida.end(() => resolve(codigo)));
  });
}

async function main() {
  const o = lerOpcoes(process.argv.slice(2));
  const { EXPERIMENT_CONFIG } = await import("./config.js");
  const { listarProblemas, construirEnvelopes } = await import("./src/envelopes.js");
  const { versaoDoCodigo } = await import("./src/run.js");
  // As duas variáveis abaixo existem SÓ para o teste de integração, que troca o
  // executor por um de mentira e a pasta de trabalho por uma temporária, para
  // exercitar o laço inteiro (cópia, manifesto, recusas, teto) sem chamar modelo.
  const executor = process.env.STI_CAMPANHA_EXECUTOR || path.join(__dirname, "run-benchmark.mjs");
  const resultsDir = process.env.STI_CAMPANHA_RESULTS_DIR || EXPERIMENT_CONFIG.resultsDir;
  const codigo = versaoDoCodigo();
  const grupos = planejar(o);
  if (!grupos.length) throw new Error("nenhum grupo do plano casa com --so / --grupos");

  // ── conferência do corpus: quantos problemas cada pacote mede (sem chamar modelo)
  const aptos = {};
  for (const dominio of new Set(grupos.map((g) => g.dominio))) {
    const d = EXPERIMENT_CONFIG.domains[dominio];
    const { casos } = listarProblemas(d.dir);
    const n = casos.filter(
      (c) =>
        construirEnvelopes(c.brdPath, c.manifesto, {
          caso: c.caso,
          camposDaInterface: c.camposDaInterface,
          semantica: c.semantica,
        }).usabilidade.apto
    ).length;
    aptos[dominio] = { total: casos.length, aptos: n };
  }

  console.log(`\nCAMPANHA — instrumento da Emenda 6, ${PLANOS[o.plano].titulo}`);
  console.log(
    `código: ${codigo.commit?.slice(0, 8) || "?"} (${codigo.branch || "?"})${codigo.sujo ? " · COM MUDANÇA NÃO GRAVADA" : ""}`
  );
  const direto = (id) =>
    EXPERIMENT_CONFIG.models.find((m) => m.id === id)?.provider === "anthropic";
  const precisaAnthropic = grupos.some((g) => direto(g.modelo));
  console.log(
    `teto de custo: US$ ${o.tetoUSD} na OpenRouter` +
      (precisaAnthropic ? ` · US$ ${o.tetoAnthropicUSD} na Anthropic (estimado)` : "") +
      (o.ensaio ? "  ·  ENSAIO (1 problema, 1 réplica)" : "") +
      "\n"
  );
  console.log(`   ${"grupo".padEnd(34)}${"problemas".padEnd(22)}${"réplicas".padEnd(10)}gerações`);
  let geracoes = 0;
  for (const g of grupos) {
    const a = aptos[g.dominio];
    const n = o.ensaio ? 1 : g.amostra ? Math.min(g.amostra, a.aptos) : a.aptos;
    const k = o.ensaio ? 1 : (g.replicas ?? o.replicas);
    geracoes += n * k;
    const quais =
      o.ensaio || g.amostra ? `${n} sorteados de ${a.aptos}` : `${a.aptos} aptos de ${a.total}`;
    console.log(
      `   ${nomeDoGrupo(g).padEnd(34)}${quais.padEnd(22)}${String(k).padEnd(10)}${n * k}${g.desenho === "fora" ? "   (fora do desenho)" : ""}`
    );
  }
  console.log(`\n   ${grupos.length} grupos · ${geracoes} gerações previstas\n`);

  if (!o.executar) {
    console.log("Nada foi executado nem gasto. Para rodar:");
    console.log(
      "  node rodar-campanha.mjs --executar --destino <pasta fora do repositório> --chave-em <arquivo com a chave>\n"
    );
    return;
  }

  // ── a chave: do ambiente, ou de um arquivo que contém só ela. Nunca é impressa.
  const env = { ...process.env };
  if (!env.OPENROUTER_API_KEY && o.chaveEm) {
    env.OPENROUTER_API_KEY = fs.readFileSync(o.chaveEm, "utf8").trim();
  }
  // A chave da Anthropic vai SÓ para o processo de cada grupo. Ela não deve
  // virar variável de ambiente do terminal: ferramentas como o Claude Code
  // passariam a cobrar o próprio uso nela.
  if (!env.ANTHROPIC_API_KEY && o.chaveAnthropicEm) {
    env.ANTHROPIC_API_KEY = fs.readFileSync(o.chaveAnthropicEm, "utf8").trim();
  }
  const problemas = impedimentos(o, {
    resultsDir,
    temChave: !!env.OPENROUTER_API_KEY,
    codigo,
    precisaAnthropic,
    temChaveAnthropic: !!env.ANTHROPIC_API_KEY,
  });
  if (problemas.length) {
    console.error("Não vou rodar:\n" + problemas.map((p) => `  - ${p}`).join("\n") + "\n");
    process.exit(1);
  }

  const pasta = o.ensaio ? path.join(o.destino, "ensaio") : o.destino;
  fs.mkdirSync(path.join(pasta, "logs"), { recursive: true });
  const arqManifesto = path.join(pasta, "MANIFESTO.json");
  const manifesto = fs.existsSync(arqManifesto)
    ? JSON.parse(fs.readFileSync(arqManifesto, "utf8"))
    : {
        campanha: "emenda-6",
        plano: o.plano,
        desenho: PLANOS[o.plano].titulo,
        iniciadaEm: new Date().toISOString(),
        grupos: [],
      };
  const gravarManifesto = () => fs.writeFileSync(arqManifesto, JSON.stringify(manifesto, null, 2));
  const feitos = new Map(manifesto.grupos.map((x) => [x.nome, x]));
  // O custo de um grupo é o que o PROVEDOR cobrou (diferença do uso da chave),
  // quando ele responde; senão, a estimativa pela tabela de preços. O teste de
  // integração troca o executor por um de mentira e não consulta provedor nenhum.
  const custoDe = (x) => x.custoRealUSD ?? x.custoEstimadoUSD ?? 0;
  const gastoAnterior =
    manifesto.custoAcumuladoUSD ?? manifesto.grupos.reduce((s, x) => s + custoDe(x), 0);
  const consultar = !process.env.STI_CAMPANHA_EXECUTOR;
  const naChegada = consultar ? await consultarChave(env.OPENROUTER_API_KEY) : estadoDaChave(null);
  if (consultar) {
    console.log(
      naChegada.usado === null
        ? "chave: o provedor não informou o uso; o custo de cada grupo será a estimativa pela tabela de preços"
        : `chave: US$ ${naChegada.usado.toFixed(2)} já usados` +
            (naChegada.limite === null
              ? " · SEM LIMITE no provedor (o único freio é o teto deste roteiro)"
              : ` · limite de US$ ${naChegada.limite.toFixed(2)} no provedor`)
    );
  }
  if (precisaAnthropic) {
    console.log(
      "Anthropic: o gasto é ESTIMADO pelos tokens e pela tabela de preços (o provedor não informa o gasto de uma chave comum)"
    );
  }
  let estimadoAgora = 0; // soma das estimativas (parte da OpenRouter) dos grupos desta execução
  let gasto = gastoAnterior; // OpenRouter
  let gastoAnthropic = manifesto.custoAnthropicAcumuladoUSD ?? 0;

  // ── a fila ────────────────────────────────────────────────────────────────
  // `--paralelo N` roda N grupos ao mesmo tempo. A fila do plano dos equivalentes
  // vai pacote a pacote com os modelos em seguida, então N = 4 roda os quatro
  // modelos de um pacote juntos: provedores diferentes, sem disputa de limite.
  //
  // Um grupo que falha, ou o teto atingido, NÃO derruba o processo na hora: os
  // grupos que já estão rodando são pagos de qualquer jeito, então eles terminam
  // e são guardados, e só depois o roteiro sai com erro.
  let parada = null;
  const emParalelo = o.paralelo > 1;

  const processar = async (g) => {
    const nome = nomeDoGrupo(g);
    const destino = path.join(pasta, `${nome}.json`);
    if (fs.existsSync(destino)) {
      if (o.retomar && feitos.has(nome)) {
        console.log(`── ${nome}: já está no destino, pulando`);
        return;
      }
      parada ||=
        `${destino} já existe. Não escrevo por cima de resultado. ` +
        `Use --retomar para continuar uma campanha interrompida, ou outro --destino.`;
      return;
    }
    if (gasto >= o.tetoUSD) {
      parada ||= `antes de ${nome}: o custo acumulado na OpenRouter (US$ ${gasto.toFixed(2)}) chegou ao teto de US$ ${o.tetoUSD}.`;
      return;
    }
    if (precisaAnthropic && gastoAnthropic >= o.tetoAnthropicUSD) {
      parada ||= `antes de ${nome}: o custo estimado na Anthropic (US$ ${gastoAnthropic.toFixed(2)}) chegou ao teto de US$ ${o.tetoAnthropicUSD}.`;
      return;
    }

    console.log(`\n══ ${nome} ${"═".repeat(Math.max(0, 60 - nome.length))}`);
    const origem = arquivoDoExecutor(g, { resultsDir, ensaio: o.ensaio });
    fs.rmSync(origem, { force: true }); // resto de corrida anterior não pode passar por resultado desta
    const t0 = Date.now();
    const antes = consultar ? await consultarChave(env.OPENROUTER_API_KEY) : estadoDaChave(null);
    const saiu = await rodarGrupo(g, o, {
      env,
      executor,
      log: path.join(pasta, "logs", `${nome}.log`),
      prefixo: emParalelo ? `[${nome}] ` : "",
    });
    if (saiu !== 0 || !fs.existsSync(origem)) {
      parada ||=
        `o grupo ${nome} não terminou (código ${saiu}). O log está em ${path.join(pasta, "logs", `${nome}.log`)}. ` +
        `Depois de resolver, rode de novo com --retomar.`;
      return;
    }

    fs.copyFileSync(origem, destino, fs.constants.COPYFILE_EXCL);
    const dados = JSON.parse(fs.readFileSync(destino, "utf8"));
    const uso = dados.manifesto?.uso || {};
    const saldo = custoPorSaldo(uso);
    estimadoAgora += saldo.openrouter;
    gastoAnthropic += saldo.anthropic;
    const depois = consultar ? await consultarChave(env.OPENROUTER_API_KEY) : estadoDaChave(null);
    // Com grupos em paralelo a diferença do uso da chave mistura vários grupos,
    // então o custo cobrado por grupo só é registrado na fila de um em um.
    const custoRealUSD =
      !emParalelo && antes.usado !== null && depois.usado !== null
        ? Math.round(Math.max(0, depois.usado - antes.usado) * 10000) / 10000
        : null;
    // O acumulado usa a diferença desde o começo desta execução, e não a soma
    // grupo a grupo: o provedor pode demorar alguns segundos para contabilizar,
    // e o que ficou para trás num grupo aparece no seguinte.
    gasto =
      gastoAnterior +
      (naChegada.usado !== null && depois.usado !== null
        ? Math.max(0, depois.usado - naChegada.usado)
        : estimadoAgora);
    manifesto.grupos.push({
      nome,
      ...g,
      arquivo: path.basename(destino),
      sha256: sha256(destino),
      bytes: fs.statSync(destino).size,
      terminouEm: new Date().toISOString(),
      minutos: Math.round((Date.now() - t0) / 6000) / 10,
      problemas: dados.agregado?.n || null,
      custoEstimadoUSD: uso.custoEstimadoUSD ?? null,
      custoAnthropicEstimadoUSD: saldo.anthropic,
      custoRealUSD,
      chamadas: uso.chamadas ?? null,
      tokensDeEntrada: uso.tokensDeEntrada ?? null,
      tokensDeSaida: uso.tokensDeSaida ?? null,
      codigo: dados.manifesto?.codigo || null,
      referencia: dados.manifesto?.referencia || null,
    });
    manifesto.custoAcumuladoUSD = Math.round(gasto * 10000) / 10000;
    manifesto.custoAnthropicAcumuladoUSD = Math.round(gastoAnthropic * 10000) / 10000;
    gravarManifesto();
    console.log(
      `   ${nome} guardado em ${destino}  ·  custo do grupo: OpenRouter US$ ${(custoRealUSD ?? saldo.openrouter).toFixed(2)}` +
        `${custoRealUSD === null ? " (estimado)" : " (cobrado)"}` +
        (saldo.anthropic ? `, Anthropic US$ ${saldo.anthropic.toFixed(2)} (estimado)` : "") +
        `  ·  acumulado: OpenRouter US$ ${gasto.toFixed(2)}` +
        (precisaAnthropic ? `, Anthropic US$ ${gastoAnthropic.toFixed(2)}` : "")
    );
  };

  let proximo = 0;
  const trabalhador = async () => {
    while (!parada && proximo < grupos.length) await processar(grupos[proximo++]);
  };
  await Promise.all(Array.from({ length: Math.min(o.paralelo, grupos.length) }, trabalhador));
  if (parada) {
    gravarManifesto();
    console.error(`\nParei: ${parada}`);
    process.exit(1);
  }

  manifesto.terminadaEm = new Date().toISOString();
  gravarManifesto();
  console.log(`\nCampanha terminada. ${manifesto.grupos.length} grupos em ${pasta}`);
  console.log(
    `Custo na OpenRouter: US$ ${gasto.toFixed(2)} (cobrado pelo provedor quando ele informou; senão, estimado)`
  );
  if (precisaAnthropic) {
    console.log(`Custo na Anthropic: US$ ${gastoAnthropic.toFixed(2)} (estimado)`);
  }
  console.log(`Tabelas do artigo:  node src/resumir-campanha.mjs ${pasta}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("\nErro:", err.message);
    process.exit(1);
  });
}
