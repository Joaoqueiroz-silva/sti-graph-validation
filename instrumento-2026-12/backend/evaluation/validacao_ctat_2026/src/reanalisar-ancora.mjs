#!/usr/bin/env node
/**
 * reanalisar-ancora.mjs — aplica as DUAS âncoras sobre uma campanha já gravada.
 *
 * Por que isto existe, e por que não é uma nova campanha: a pergunta é sobre a
 * RÉGUA, não sobre o robô. Rodar os agentes de novo traria ruído de corrida
 * (temperatura > 0) misturado ao efeito da mudança de âncora, e aí não daria para
 * saber o que causou o quê. Aqui os grafos são exatamente os mesmos; só a régua
 * muda. É o desenho que isola o efeito.
 *
 * Reporta, lado a lado:
 *   estrita    piso da cobertura, a regra que já existia
 *   permissiva teto, descartando `campo =` quando `campo` é um componente da tela
 *   obediência quanto o agente escreveu no formato contratado (valor atômico)
 *
 * Uso:
 *   node src/reanalisar-ancora.mjs results/8_12/gemini-flash-lite/campanha.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXPERIMENT_CONFIG } from "../config.js";
import { listarProblemas, construirEnvelopes } from "./envelopes.js";
import { q2Cobertura, q3bErrosNoLugar, criarAncora, obedienciaDeFormato } from "./metrics.js";
import { icUnilateral } from "./stats.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—");

/** Reconstrói o grafo neutro do robô a partir do resumo gravado na corrida. */
function roboDoResumo(resumo) {
  if (!resumo) return null;
  return {
    steps: (resumo.passos || []).map((k, i) => ({ key: k, answer: k, kc: null, order: i + 1 })),
    misconceptions: (resumo.misconceptions || []).map((m) => ({
      key: m.chave,
      wrongAnswer: m.valor,
      stepKey: m.passo,
      mechanical: false,
    })),
    hints: Object.entries(resumo.dicasPorPasso || {}).flatMap(([stepKey, n]) =>
      Array.from({ length: n }, (_, i) => ({ stepKey, level: i + 1, text: "·" }))
    ),
    transitions: [],
  };
}

const arquivo = process.argv[2];
if (!arquivo || !fs.existsSync(arquivo)) {
  console.error("uso: node src/reanalisar-ancora.mjs <caminho da campanha .json>");
  process.exit(1);
}
const campanha = JSON.parse(fs.readFileSync(arquivo, "utf8"));
const dominio =
  EXPERIMENT_CONFIG.domains[campanha.manifesto?.dominio || campanha.agregado?.dominio];
if (!dominio) {
  console.error("não consegui identificar o domínio desta campanha");
  process.exit(1);
}
const porCaso = new Map(listarProblemas(dominio.dir).casos.map((c) => [c.caso, c]));

const linhas = [];
const q2Est = [],
  q2Per = [],
  q3bEst = [],
  q3bPer = [],
  obed = [];
let resgatados = 0;

for (const r of campanha.resultados.filter((x) => x.estado === "ok")) {
  const c = porCaso.get(r.caso);
  if (!c) continue;
  const { B, A } = construirEnvelopes(c.brdPath, c.manifesto, {
    caso: c.caso,
    camposDaInterface: c.camposDaInterface,
  });
  const campos = new Set((A.components || []).map((x) => x.id));
  const estrita = criarAncora(null, "estrita");
  const permissiva = criarAncora(campos, "permissiva");

  // Une as réplicas válidas, que é a leitura de "quanto o sistema cobre em k tentativas".
  const robos = (r.runs || [])
    .filter((x) => x.estado === "ok" && x.resumoRobo)
    .map((x) => roboDoResumo(x.resumoRobo));
  if (!robos.length) continue;
  const uniao = {
    steps: robos[0].steps,
    misconceptions: robos.flatMap((x) => x.misconceptions),
    hints: robos.flatMap((x) => x.hints),
    transitions: [],
  };

  const a = q2Cobertura(B, uniao, { ancora: estrita });
  const b = q2Cobertura(B, uniao, { ancora: permissiva });
  const pa = q3bErrosNoLugar(B, uniao, { ancora: estrita });
  const pb = q3bErrosNoLugar(B, uniao, { ancora: permissiva });
  const o = obedienciaDeFormato(uniao.misconceptions, campos);

  if (a.applicable) q2Est.push({ value: a.value, cluster: r.caso });
  if (b.applicable) q2Per.push({ value: b.value, cluster: r.caso });
  if (pa.applicable) q3bEst.push({ value: pa.value, cluster: r.caso });
  if (pb.applicable) q3bPer.push({ value: pb.value, cluster: r.caso });
  if (o.applicable) obed.push({ value: o.value, cluster: r.caso });
  if (b.applicable && a.applicable && b.value > a.value) resgatados++;

  linhas.push(
    "  " +
      r.caso.padEnd(24).slice(0, 24) +
      "cobertura " +
      pct(a.value).padStart(6) +
      " → " +
      pct(b.value).padStart(6) +
      "   posição " +
      pct(pa.value).padStart(6) +
      " → " +
      pct(pb.value).padStart(6) +
      "   formato atômico " +
      pct(o.value).padStart(6)
  );
}

const ic = (rows) =>
  rows.length
    ? icUnilateral(rows, { seed: EXPERIMENT_CONFIG.stats.seed, iterations: 10000 })
    : null;
const linha = (rot, e, p) => {
  const A = ic(e),
    B = ic(p);
  console.log(
    "  " +
      rot.padEnd(26) +
      (A ? `${pct(A.mean)} [${pct(A.lowerUnilateral95)}→]` : "—").padEnd(22) +
      (B ? `${pct(B.mean)} [${pct(B.lowerUnilateral95)}→]` : "—").padEnd(22) +
      (A && B ? `${((B.mean - A.mean) * 100).toFixed(1)} p.p.` : "")
  );
};

console.log(`\nREANÁLISE DE ÂNCORA — ${path.basename(arquivo)}`);
console.log(`domínio ${dominio.id} · ${linhas.length} problemas · mesmos grafos, duas réguas\n`);
console.log(linhas.join("\n"));
console.log(
  `\n  ${"".padEnd(26)}${"ESTRITA (piso)".padEnd(22)}${"PERMISSIVA (teto)".padEnd(22)}diferença`
);
console.log("  " + "─".repeat(76));
linha("cobertura de erros", q2Est, q2Per);
linha("erro no estado certo", q3bEst, q3bPer);
const o = ic(obed);
console.log(
  "\n  obediência ao formato atômico: " +
    (o ? `${pct(o.mean)} [${pct(o.lowerUnilateral95)}→]` : "—")
);
console.log(
  `  problemas em que a âncora permissiva resgatou algum erro: ${resgatados}/${linhas.length}`
);
console.log(
  resgatados === 0
    ? "\n  → a grafia NÃO era o gargalo nesta campanha: as duas réguas dão o mesmo número.\n"
    : "\n  → parte da 'cobertura baixa' era artefato de grafia. A distância entre as duas colunas é a medida disso.\n"
);
