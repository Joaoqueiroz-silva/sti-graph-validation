#!/usr/bin/env node
/**
 * reanalisar-ordem-variante.mjs — aplica a referência LEGADA e a da EMENDA 6
 * sobre uma campanha já gravada, lado a lado.
 *
 * Por que isto existe, e por que não é uma nova campanha: a Emenda 6
 * (2026-12-12) muda a RÉGUA, não o robô. Rodar os agentes de novo misturaria o
 * ruído de corrida (temperatura > 0) com o efeito da mudança. Aqui os grafos do
 * robô são exatamente os que a campanha gravou (`resumoRobo` de cada réplica);
 * só a referência do especialista muda. É o mesmo desenho de
 * `reanalisar-ancora.mjs`.
 *
 * O que muda entre as duas colunas:
 *   - o caminho de referência é o do ramo aplicável ao problema, sem as arestas
 *     do outro ramo anexadas (6.18; respostas alternativas em 6.21, 8.11, 6.05);
 *   - o catálogo de erros é o daquele ramo, sem erro em componente escondido;
 *   - aparece uma terceira leitura do Q3a, por passo e na ordem que o tutor do
 *     especialista aceita.
 * Um problema que era apto e deixa de ser (6.18 `1frac`) é listado, não some.
 *
 * LIMITE DECLARADO: o `resumoRobo` guarda a CHAVE de cada passo do robô (a
 * resposta já canonizada; na falta dela o KC; na falta dos dois, `step#N`), não
 * a resposta crua. É o suficiente para Q2 e Q3a: um passo sem resposta fica com
 * o nome do KC como âncora, que não casa com valor nenhum do especialista, do
 * mesmo jeito que na medição original. Q3b, Q3c, Q4 e Q5 não são recalculados.
 * E os grafos do robô foram autorados com o Envelope A da época: no 6.18 isso
 * inclui os campos das duas variantes, o que só uma campanha nova corrige.
 *
 * Uso:
 *   node src/reanalisar-ordem-variante.mjs results/_campanhas/8_12-controle.json [outra.json ...]
 *   node src/reanalisar-ordem-variante.mjs --json saida.json results/_campanhas/*.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXPERIMENT_CONFIG } from "../config.js";
import { listarProblemas, construirEnvelopes } from "./envelopes.js";
import { q2Cobertura, q3aEstados, q3aOrdemAceita } from "./metrics.js";
import { icUnilateral } from "./stats.js";

const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—");

/** Reconstrói o grafo neutro do robô a partir do resumo gravado na corrida. */
export function roboDoResumo(resumo) {
  if (!resumo) return null;
  return {
    steps: (resumo.passos || []).map((k, i) => ({
      key: k,
      answer: /^step#\d+$/.test(String(k)) ? null : k,
      kc: null,
      order: i + 1,
      actor: "",
    })),
    misconceptions: (resumo.misconceptions || []).map((m) => ({
      key: m.chave,
      wrongAnswer: m.valor,
      stepKey: m.passo,
      mechanical: false,
    })),
    hints: [],
    transitions: [],
  };
}

/** Mediana baixa das réplicas aplicáveis, a mesma regra de `medianaDasReplicas`. */
function medianaBaixa(metricas) {
  const vals = metricas
    .filter((m) => m && m.applicable !== false && Number.isFinite(m.value))
    .map((m) => m.value)
    .sort((a, b) => a - b);
  return vals.length ? vals[Math.floor((vals.length - 1) / 2)] : null;
}

/**
 * Recalcula uma campanha nas duas referências.
 * @param {object} campanha  o JSON gravado por `gravarCampanha`
 * @param {string} dominioDir pasta do domínio (EXPERIMENT_CONFIG.domains[x].dir)
 * @returns {{ problemas: object[], deixaramDeSerAptos: string[] }}
 */
export function reanalisarCampanha(campanha, dominioDir) {
  const porCaso = new Map(listarProblemas(dominioDir).casos.map((c) => [c.caso, c]));
  const problemas = [];
  const deixaramDeSerAptos = [];

  for (const r of (campanha.resultados || []).filter((x) => x.estado === "ok")) {
    const c = porCaso.get(r.caso);
    if (!c) continue;
    const base = { caso: c.caso, camposDaInterface: c.camposDaInterface, semantica: c.semantica };
    const legado = construirEnvelopes(c.brdPath, c.manifesto, { ...base, referencia: "legada" });
    const novo = construirEnvelopes(c.brdPath, c.manifesto, base);
    const robos = (r.runs || [])
      .filter((x) => x.estado === "ok" && !x.contaminadoPorFallback && x.resumoRobo)
      .map((x) => roboDoResumo(x.resumoRobo));
    if (!robos.length) continue;
    if (!novo.usabilidade.apto) deixaramDeSerAptos.push(r.caso);

    const porReplica = (f) => medianaBaixa(robos.map(f));
    const ordem = robos.map((x) => q3aOrdemAceita(novo.B, x));
    problemas.push({
      caso: r.caso,
      aptoNaEmenda6: novo.usabilidade.apto,
      q2Legado: porReplica((x) => q2Cobertura(legado.B, x)),
      q2Novo: novo.usabilidade.apto ? porReplica((x) => q2Cobertura(novo.B, x)) : null,
      q3aGravado: Number.isFinite(r.metrics?.q3a?.value) ? r.metrics.q3a.value : null,
      q3aLegado: porReplica((x) => q3aEstados(legado.B, x)),
      q3aNovo: porReplica((x) => q3aEstados(novo.B, x)),
      q3aPorPassoNaDemonstracao: medianaBaixa(
        ordem.map((m) => ({ ...m, value: m.naOrdemDaDemonstracao }))
      ),
      q3aPorPassoNaOrdemAceita: medianaBaixa(ordem),
      exato: ordem.every((m) => m.exato !== false),
    });
  }
  return { problemas, deixaramDeSerAptos };
}

/** Média entre problemas com limite inferior unilateral, como o resto do instrumento. */
export function resumir(problemas, campo, opts = {}) {
  const linhas = problemas
    .filter((p) => Number.isFinite(p[campo]) && (!opts.soAptos || p.aptoNaEmenda6))
    .map((p) => ({ value: p[campo], cluster: p.caso }));
  if (!linhas.length) return null;
  const ic = icUnilateral(linhas, { seed: EXPERIMENT_CONFIG.stats.seed, iterations: 10000 });
  return { media: ic.mean, limiteInferior: ic.lowerUnilateral95, n: linhas.length };
}

function main() {
  const args = process.argv.slice(2);
  const iJson = args.indexOf("--json");
  const saida = iJson >= 0 ? args.splice(iJson, 2)[1] : null;
  if (!args.length || args.some((a) => !fs.existsSync(a))) {
    console.error(
      "uso: node src/reanalisar-ordem-variante.mjs [--json saida.json] <campanha.json> [...]"
    );
    process.exit(1);
  }
  const tudo = [];
  for (const arquivo of args) {
    const campanha = JSON.parse(fs.readFileSync(arquivo, "utf8"));
    const dominio =
      EXPERIMENT_CONFIG.domains[campanha.manifesto?.dominio || campanha.agregado?.dominio];
    if (!dominio) {
      console.error(`${arquivo}: não consegui identificar o domínio desta campanha`);
      process.exitCode = 1;
      continue;
    }
    const { problemas, deixaramDeSerAptos } = reanalisarCampanha(campanha, dominio.dir);
    const linha = (rot, campo, opts) => {
      const r = resumir(problemas, campo, opts);
      console.log(
        `  ${rot.padEnd(46)}${r ? `${pct(r.media)} [${pct(r.limiteInferior)}→]  n=${r.n}` : "—"}`
      );
      return r;
    };
    console.log(`\nREANÁLISE DE ORDEM E VARIANTE — ${path.basename(arquivo)}`);
    console.log(
      `domínio ${dominio.id} · braço ${campanha.braco || campanha.manifesto?.braco || "?"} · ` +
        `${problemas.length} problemas · mesmos grafos do robô, duas referências\n`
    );
    const resumo = {
      q2Legado: linha("Q2 cobertura de erros, referência legada", "q2Legado"),
      q2Novo: linha("Q2 cobertura de erros, Emenda 6", "q2Novo", { soAptos: true }),
      q3aGravado: linha("Q3a gravado na campanha", "q3aGravado"),
      q3aLegado: linha("Q3a recalculado, referência legada", "q3aLegado"),
      q3aNovo: linha("Q3a, Emenda 6 (ordem da demonstração)", "q3aNovo"),
      q3aPorPassoNaDemonstracao: linha(
        "  por passo, ordem da demonstração",
        "q3aPorPassoNaDemonstracao"
      ),
      q3aPorPassoNaOrdemAceita: linha(
        "  por passo, ordem que o tutor aceita",
        "q3aPorPassoNaOrdemAceita"
      ),
    };
    if (deixaramDeSerAptos.length) {
      console.log(
        `\n  deixam de ser aptos na Emenda 6 (${deixaramDeSerAptos.length}): ${deixaramDeSerAptos.join(", ")}`
      );
    }
    if (problemas.some((p) => !p.exato)) {
      console.log("  atenção: há problema em que a leitura por ordem aceita saiu como PISO.");
    }
    tudo.push({
      arquivo: path.basename(arquivo),
      dominio: dominio.id,
      braco: campanha.braco || campanha.manifesto?.braco || null,
      resumo,
      deixaramDeSerAptos,
      problemas,
    });
  }
  if (saida) {
    fs.writeFileSync(saida, JSON.stringify(tudo, null, 2));
    console.log(`\ngravado em ${saida}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
