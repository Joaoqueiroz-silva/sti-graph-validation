#!/usr/bin/env node
/**
 * run-benchmark.mjs — executor da campanha (reescrito em 21/08/2026).
 *
 * Diferenças que importam em relação ao executor anterior:
 *
 *   - carrega o `.env` sozinho e ABORTA se faltar chave. Antes, sem variáveis de
 *     ambiente a campanha rodava até o fim e gravava uma campanha inteiramente
 *     vazia com números plausíveis;
 *   - não existe mais caminho que produza número de métrica sem ter medido. O
 *     antigo `--dry-run` devolvia valores fixos e os gravava no mesmo lugar de uma
 *     campanha real; virou `--preflight`, que só responde se o corpus é mensurável;
 *   - problema que falha conta como falha do braço; problema que o corpus não
 *     permite medir sai declarado como inapto, com motivo;
 *   - k réplicas por problema, mediana reportada, união reportada ao lado;
 *   - nenhum veredito de não-inferioridade sem banda humano-humano.
 *
 * Uso:
 *   node run-benchmark.mjs --domain 8_12 --model gemini-flash-lite --replicas 3
 *   node run-benchmark.mjs --domain 8_12 --all-models --replicas 3
 *   node run-benchmark.mjs --domain 8_12 --model qwen-3-max --case "CD sales" --replicas 1
 *   node run-benchmark.mjs --domain 8_12 --model claude-opus-5.5 --amostra 3 --replicas 1   # 3 problemas sorteados
 *   node run-benchmark.mjs --domain 8_12 --preflight        # sem LLM, só checa o corpus
 *   node run-benchmark.mjs --domain 8_12 --sem-tela         # braço de controle (sem a tela no prompt)
 *   node run-benchmark.mjs --domain 8_12 --sem-tela --com-orcamento   # 4a célula do 2x2
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── .env: carregado aqui, não deixado a cargo de quem digita o comando ───────
const envPath = process.env.DOTENV_CONFIG_PATH || path.resolve(__dirname, "../../../.env");
try {
  createRequire(import.meta.url)("dotenv").config({ path: envPath });
} catch {
  /* dotenv ausente: a checagem dura abaixo dá a mensagem certa */
}

const { EXPERIMENT_CONFIG } = await import("./config.js");
const { exigirAmbiente, rodarCampanha, agregarBraco, compararBracos, gravarCampanha } =
  await import("./src/run.js");
const { listarProblemas, construirEnvelopes } = await import("./src/envelopes.js");
const { getUsageTotals, resetUsageTotals } = await import("../../lib/llm/cost-tracker.js");

function args() {
  const a = process.argv.slice(2);
  const o = {
    domain: EXPERIMENT_CONFIG.defaultDomain,
    model: null,
    allModels: false,
    replicas: 3,
    limite: null,
    amostra: null,
    caso: null,
    pularJuiz: false,
    preflight: false,
    semTela: false,
    comRestricoes: false,
    semOrcamento: false,
    comOrcamento: false,
    replicasEmParalelo: false,
  };
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1];
    if (a[i] === "--domain" && v) o.domain = a[++i];
    else if (a[i] === "--model" && v) o.model = a[++i];
    else if (a[i] === "--all-models") o.allModels = true;
    else if (a[i] === "--replicas" && v) o.replicas = Math.max(1, parseInt(a[++i], 10));
    else if (a[i] === "--limit" && v) o.limite = parseInt(a[++i], 10);
    // 2026-12-12 (Emenda 7): N problemas SORTEADOS com a semente da campanha, entre
    // os que o corpus permite medir. `--limit` pega os N primeiros, que nestes
    // pacotes costumam ser vizinhos do mesmo molde. O sorteio não depende do
    // modelo: dois modelos no mesmo pacote recebem os mesmos problemas.
    else if (a[i] === "--amostra" && v) o.amostra = Math.max(1, parseInt(a[++i], 10));
    else if (a[i] === "--case" && v) o.caso = a[++i];
    else if (a[i] === "--skip-judge") o.pularJuiz = true;
    else if (a[i] === "--preflight" || a[i] === "--dry-run") o.preflight = true;
    // Braço de CONTROLE: mesmos agentes, mesmo corpus, MESMO parser — só sem o
    // bloco de tela no prompt. É o que separa o efeito da inversão de ordem do
    // efeito do conserto do parser, que sozinho já levanta a cobertura.
    else if (a[i] === "--sem-tela") o.semTela = true;
    // 2026-08-27 (orientação de 26/08): entrega ao agente as RESTRIÇÕES
    // ESTRUTURAIS da tela (tipo de dado por campo e ordem de preenchimento em
    // etapas), lidas de `restricoes/<pacote>.json`. Ver src/restricoes-de-tela.js.
    else if (a[i] === "--com-restricoes") o.comRestricoes = true;
    // Isola o efeito do orçamento de saída sobre Q4: mantém a tela, tira o limite.
    else if (a[i] === "--sem-orcamento") o.semOrcamento = true;
    // Quarta célula do 2x2: liga o orçamento SEM a tela. Só com as quatro células
    // o efeito da ORDEM se separa do efeito da COMPRESSÃO DE SAÍDA.
    else if (a[i] === "--com-orcamento") o.comOrcamento = true;
    // 2026-12-12: as réplicas de um mesmo problema ao mesmo tempo. Não muda o que
    // é medido, só o tempo de relógio.
    else if (a[i] === "--replicas-em-paralelo") o.replicasEmParalelo = true;
  }
  return o;
}

/** Tokens e custo estimado acumulados desde o último `resetUsageTotals()`. */
function usoDoBraco() {
  const u = getUsageTotals();
  return {
    chamadas: u.totalCalls,
    tokensDeEntrada: u.totalPromptTokens,
    tokensDeSaida: u.totalCompletionTokens,
    custoEstimadoUSD: Math.round(u.totalCostUSD * 10000) / 10000,
    porModelo: u.byModel,
  };
}

const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—");
// O "!" marca IC com clusters insuficientes: o número sai, mas não é para ser lido
// como precisão. Bootstrap de 1 problema devolve intervalo de largura zero.
const ic = (m) =>
  m?.ic ? `${pct(m.ic.mean)} [${pct(m.ic.lowerUnilateral95)}→]${m.ic.confiavel ? "" : " !"}` : "—";

function tabela(agregados, dominio) {
  const larg = 22;
  const col = (s) =>
    String(s ?? "—")
      .padEnd(larg)
      .slice(0, larg);
  const linha = (rot, f) =>
    console.log(`| ${rot.padEnd(34)} | ` + agregados.map((a) => col(f(a))).join(" | ") + " |");

  console.log(`\n${"═".repeat(38 + agregados.length * (larg + 3))}`);
  console.log(`RESULTADOS — ${dominio.name}`);
  console.log(
    `Média [limite inferior do IC 95% unilateral, bootstrap de cluster semeado]  ·  "!" = clusters insuficientes`
  );
  console.log("═".repeat(38 + agregados.length * (larg + 3)));
  console.log(
    `| ${"".padEnd(34)} | ` + agregados.map((a) => col(a.modelo.label)).join(" | ") + " |"
  );
  console.log(`| ${"-".repeat(34)} | ` + agregados.map(() => "-".repeat(larg)).join(" | ") + " |");
  linha("problemas medidos", (a) => `${a.n.medidos}/${a.n.total}`);
  linha("inaptos (corpus não permite)", (a) => a.n.inaptos);
  linha("falhas do braço", (a) => a.n.falhas);
  linha("Q1 integridade estrutural", (a) => ic(a.metricas.q1));
  linha("Q2 cobertura conceitual", (a) => ic(a.metricas.q2));
  linha("Q2 união das réplicas", (a) => ic(a.metricas.q2Uniao));
  linha("Q3a estados presentes", (a) => ic(a.metricas.q3a));
  linha("  ↳ por passo, na ordem aceita", (a) => ic(a.metricas.q3aOrdem));
  linha("Q3b erros no lugar certo", (a) => ic(a.metricas.q3b));
  linha("Q3c dicas no lugar certo", (a) => ic(a.metricas.q3c));
  linha("Q4 remediação adequada", (a) => ic(a.metricas.q4));
  linha("Q5 extras válidos (juiz)", (a) => ic(a.metricas.q5));
  linha("  ↳ juiz rejeita distratores", (a) =>
    pct(a.juiz?.validadeDoJuizCorpus?.rejeicaoDistratoresComGuarda?.p)
  );
  linha("  ↳ juiz aprova erros do esp.", (a) =>
    pct(a.juiz?.validadeDoJuizCorpus?.aprovacaoErrosDoEspecialista?.p)
  );
  linha(
    "descartados por template",
    (a) => `${a.compilacao.descartadasPeloFiltro}/${a.compilacao.propostas}`
  );
  linha("veredito RQ1", (a) => a.naoInferioridade.verdict);
  console.log("═".repeat(38 + agregados.length * (larg + 3)));
}

/**
 * Preflight do corpus: NÃO chama LLM e NÃO produz métrica.
 *
 * Substitui o antigo `--dry-run`, que devolvia valores fixos (Q2 0,80, Q4 0,90...)
 * e os gravava com o mesmo nome e formato de uma campanha real. Nove arquivos
 * assim ficaram em `results/` até 21/08/2026, indistinguíveis de resultado
 * verdadeiro depois de fechado o terminal. Agora não existe caminho de código que
 * produza número de métrica sem ter medido: o preflight só responde "este corpus
 * é mensurável?" e mostra o motivo quando não é.
 */
function preflight(dominio, o) {
  const { pacote, casos } = listarProblemas(dominio.dir);
  const alvo = o.limite ? casos.slice(0, o.limite) : casos;
  console.log(`\nPREFLIGHT (sem LLM, sem métrica) — ${dominio.name}`);
  console.log(`pacote: ${pacote?.rotulo || "—"}  ·  ${alvo.length} problema(s)\n`);

  let aptos = 0;
  const linhas = [];
  for (const c of alvo) {
    let u,
      erro = null;
    try {
      u = construirEnvelopes(c.brdPath, c.manifesto, {
        caso: c.caso,
        camposDaInterface: c.camposDaInterface,
        semantica: c.semantica,
      }).usabilidade;
    } catch (e) {
      erro = e.message;
    }
    if (erro) {
      linhas.push(`  ✗ ${c.caso.padEnd(26).slice(0, 26)} ERRO: ${erro}`);
      continue;
    }
    if (u.apto) aptos++;
    const falta = [];
    if (!u.enunciado) falta.push("sem enunciado");
    else if (!u.enunciadoComNumero) falta.push("enunciado sem número (dado na figura?)");
    if (!u.respostaUtilizavel) falta.push("resposta só sentinela");
    if (!u.temReferenciaDeErro) falta.push("especialista sem erro conceitual");
    linhas.push(
      `  ${u.apto ? "ok" : "✗ "} ${c.caso.padEnd(26).slice(0, 26)} |R|=${String(u.errosConceituaisDistintos).padStart(2)}` +
        `  dicas=${String(u.dicasDoEspecialista).padStart(3)}  enunciado=${u.fonteEnunciado.padEnd(11)}  resposta=${u.fonteResposta.padEnd(21)}` +
        (falta.length ? `  ← ${falta.join("; ")}` : "")
    );
  }
  console.log(linhas.join("\n"));
  console.log(`\n${aptos}/${alvo.length} problemas mensuráveis.`);
  console.log(
    aptos === alvo.length
      ? "Corpus pronto para campanha.\n"
      : "Os marcados com ✗ sairão como INAPTOS, com o motivo no relatório.\n"
  );
}

async function main() {
  const o = args();
  const dominio = EXPERIMENT_CONFIG.domains[o.domain];
  if (!dominio) {
    console.error(
      `Domínio '${o.domain}' não existe. Opções: ${Object.keys(EXPERIMENT_CONFIG.domains).join(", ")}`
    );
    process.exit(1);
  }
  if (dominio.tier === "nao_serve") {
    console.error(
      `Domínio '${o.domain}' está marcado como 'nao_serve': o grafo do especialista não tem ramo de erro.\n` +
        `Rodar isso produz cobertura 1,00 por vacuidade e veredito favorável a partir de zero informação.`
    );
    process.exit(1);
  }
  if (o.preflight) return preflight(dominio, o);

  let modelos = EXPERIMENT_CONFIG.models;
  if (o.model && !o.allModels) {
    modelos = modelos.filter((m) => m.id === o.model);
    if (!modelos.length) {
      console.error(
        `Modelo '${o.model}' não existe. Opções: ${EXPERIMENT_CONFIG.models.map((m) => m.id).join(", ")}`
      );
      process.exit(1);
    }
  }
  exigirAmbiente(modelos);

  console.log(
    `\nDomínio : ${dominio.name}  (tier ${dominio.tier}, |R| médio ${dominio.rDistinctMean})`
  );
  console.log(`Braços  : ${modelos.map((m) => m.id).join(", ")}`);
  console.log(`Réplicas: ${o.replicas} por problema${o.pularJuiz ? "  ·  juiz DESLIGADO" : ""}`);
  console.log(`Semente : ${EXPERIMENT_CONFIG.stats.seed}\n`);

  // Modelo de restrições da tela, quando o braço o pede. Carregado UMA vez por
  // domínio: a interface é fixa, os problemas é que variam.
  let restricoes = null;
  if (o.comRestricoes) {
    const arq = path.resolve(__dirname, "restricoes", `${o.domain}.json`);
    if (!fs.existsSync(arq)) {
      console.error(
        `--com-restricoes pedido, mas ${path.relative(process.cwd(), arq)} não existe.\n` +
          `Rode antes:  node src/extrair-restricoes.mjs --dominio ${o.domain}`
      );
      process.exit(1);
    }
    restricoes = JSON.parse(fs.readFileSync(arq, "utf8"));
    if (!restricoes.campos?.length) {
      console.error(
        `O pacote ${o.domain} não tem interface no corpus (${restricoes.limitacoes?.[0] || "sem HTML"}).\n` +
          `Este braço não se aplica a ele.`
      );
      process.exit(1);
    }
    console.log(
      `Restrições: ${restricoes.campos.length} campos, ` +
        `${restricoes.ordemDePreenchimento.niveis.length} etapas, ` +
        `ordem por ${restricoes.ordemDePreenchimento.estrategia}\n`
    );
  }

  const agregados = [];
  for (const modelo of modelos) {
    console.log(`── ${modelo.label} ${"─".repeat(Math.max(0, 60 - modelo.label.length))}`);
    // 2026-12-12: o uso deste braço começa do zero (o acumulador é do processo, e
    // `--all-models` roda vários braços no mesmo processo).
    resetUsageTotals();
    const campanha = await rodarCampanha({
      dominio,
      modelo,
      replicas: o.replicas,
      limite: o.limite,
      amostra: o.amostra,
      seed: EXPERIMENT_CONFIG.stats.seed,
      apenasCaso: o.caso,
      pularJuiz: o.pularJuiz,
      opts: {
        semTela: o.semTela,
        semOrcamento: o.semOrcamento,
        comOrcamento: o.comOrcamento,
        restricoesDeTela: restricoes,
        replicasEmParalelo: o.replicasEmParalelo,
      },
      onProgresso: (i, n, r) => {
        const m = r.metrics || {};
        const s =
          r.estado === "ok"
            ? `Q1 ${m.q1?.value === 1 ? "ok" : "FALHA"} · Q2 ${pct(m.q2?.value)} · Q3b ${pct(m.q3b?.value)} · Q4 ${pct(m.q4?.value)}`
            : r.estado === "inapto"
              ? `INAPTO: ${r.motivo}`
              : `FALHA: ${r.motivo}`;
        console.log(`  [${String(i).padStart(2)}/${n}] ${r.caso.padEnd(26).slice(0, 26)} ${s}`);
      },
    });

    const agregado = agregarBraco(campanha, { seed: EXPERIMENT_CONFIG.stats.seed });
    agregados.push(agregado);

    const dir = path.join(EXPERIMENT_CONFIG.resultsDir, dominio.id, modelo.id);
    // 2026-08-21: uma corrida parcial (`--case` ou `--limit`) NÃO pode gravar por
    // cima da campanha completa. Aconteceu: um `--case concert` de inspeção
    // sobrescreveu o JSON de 19 problemas, e só a tabela do log sobreviveu.
    // O escopo agora entra no nome do arquivo.
    const base = o.caso
      ? `parcial-caso-${o.caso.replace(/[^A-Za-z0-9_-]+/g, "_")}`
      : o.amostra
        ? `parcial-amostra-${o.amostra}`
        : o.limite
          ? `parcial-limite-${o.limite}`
          : "campanha";

    // 2026-08-27: o BRAÇO entra no nome do arquivo.
    //
    // Até 24/08 todos os braços de um mesmo domínio e modelo gravavam em
    // `campanha.json`. Na campanha daquele dia os braços de controle rodaram por
    // último e sobrescreveram os braços com tela do 8.12 e do 6.17: dois JSONs
    // brutos perdidos, e as análises por problema deles exigem re-execução.
    // Ver RESULTADOS-2026-08-24.md, seção "Perda de dados a registrar".
    //
    // O braço padrão continua gravando em `campanha.json`, para que os ponteiros
    // já existentes continuem resolvendo.
    const braco = [
      o.semTela && "sem-tela",
      o.comRestricoes && "com-restricoes",
      o.semOrcamento && "sem-orcamento",
      o.comOrcamento && "com-orcamento",
    ]
      .filter(Boolean)
      .join("-");
    const escopo = braco ? `${base}--${braco}` : base;

    const arq = gravarCampanha(dir, escopo, {
      escopo: base === "campanha" ? "completa" : "parcial",
      braco: braco || "com-tela",
      manifesto: {
        dominio: dominio.id,
        pacote: campanha.pacote,
        modeloPretendido: modelo,
        replicas: o.replicas,
        seed: EXPERIMENT_CONFIG.stats.seed,
        // quais problemas o sorteio escolheu, quando a corrida é por amostra
        amostra: campanha.sorteio,
        juiz: o.pularJuiz ? null : EXPERIMENT_CONFIG.judge,
        braco: braco || "com-tela",
        opts: {
          semTela: o.semTela,
          comRestricoes: o.comRestricoes,
          semOrcamento: o.semOrcamento,
          comOrcamento: o.comOrcamento,
        },
        restricoesDeTela: restricoes
          ? {
              campos: restricoes.campos.length,
              etapas: restricoes.ordemDePreenchimento.niveis.length,
              estrategia: restricoes.ordemDePreenchimento.estrategia,
            }
          : null,
        // 2026-12-12: quanto este braço consumiu. Em 24/08 o custo foi anotado à
        // mão e só para dez dos dezesseis grupos. Os TOKENS aqui são os que os
        // provedores devolveram; o custo em dólar é ESTIMATIVA pela tabela de
        // preços de lib/llm/cost-tracker.js (que não tem todos os modelos e cai
        // num preço aproximado). O valor cobrado de verdade está no painel do
        // provedor.
        uso: usoDoBraco(),
      },
      agregado,
      resultados: campanha.resultados,
    });
    console.log(`  → ${arq}\n`);
  }

  tabela(agregados, dominio);

  // A/B da fragilidade F1: os MESMOS traces compilados com as duas ancoragens.
  for (const a of agregados) {
    const ic2 = (m) => (m?.ic ? `${pct(m.ic.mean)} [${pct(m.ic.lowerUnilateral95)}→]` : "—");
    const anc = a.ancoragem || {};
    console.log(
      `\n── F1 · ancoragem do erro ao passo — ${a.modelo.label} ${"─".repeat(Math.max(0, 30 - a.modelo.label.length))}`
    );
    console.log(
      `   ${"".padEnd(24)}${"ÍNDICE (como era)".padEnd(24)}${"CONTEÚDO (F1 corrigida)".padEnd(26)}diferença`
    );
    console.log("   " + "─".repeat(84));
    for (const [rot, k] of [
      ["cobertura de erros", "q2"],
      ["erro no estado certo", "q3b"],
      ["estados presentes", "q3a"],
      ["dica no estado certo", "q3c"],
    ]) {
      const A = a.metricasIndice?.[k],
        B = a.metricas?.[k];
      const d = A?.ic && B?.ic ? `${((B.ic.mean - A.ic.mean) * 100).toFixed(1)} p.p.` : "";
      console.log(`   ${rot.padEnd(24)}${ic2(A).padEnd(24)}${ic2(B).padEnd(26)}${d}`);
    }
    console.log(
      `\n   ancoragem por conteúdo: ${anc.porConteudo}/${anc.total} erros` +
        `  ·  por índice/clamp: ${(anc.porFonte?.indice || 0) + (anc.porFonte?.clamp || 0)}` +
        `  ·  rejeitados por serem a resposta certa: ${anc.rejeitadasIgualAResposta}`
    );
  }

  if (agregados.length > 1) {
    console.log(`\nRQ2 — comparação entre braços na métrica primária (Q2), com Holm:`);
    for (const c of compararBracos(agregados, "q2", { seed: EXPERIMENT_CONFIG.stats.seed })) {
      const veredito =
        c.confiavel === false
          ? `SEM PODER (${c.motivo})`
          : `p=${c.p} · p-Holm=${c.pHolm} ${c.significativo ? "(significativo)" : "(não significativo)"}`;
      console.log(`  ${c.a} vs ${c.b}: diferença ${(c.diff * 100).toFixed(1)} p.p. · ${veredito}`);
    }
  }

  const v = agregados[0]?.naoInferioridade;
  if (v?.verdict?.startsWith("inconclusivo")) {
    console.log(`\nRQ1 — ${v.verdict}`);
    console.log(`  ${v.motivo || ""}`);
  }
  console.log("");
}

main().catch((err) => {
  console.error("\nErro fatal:", err.message);
  process.exit(1);
});
