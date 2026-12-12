/**
 * src/stats.js — inferência do experimento, reescrita em 21/08/2026.
 *
 * O que a versão anterior (`stats-analysis.js`) fazia de errado, e por quê isso
 * não é detalhe:
 *
 * 1. NÃO ERA TESTE DE NÃO-INFERIORIDADE. Comparava a cobertura do robô com a
 *    constante 1,0 (`diffs = cov - 1.0`). Como a cobertura é um recall cujo
 *    denominador é o próprio catálogo do especialista, o especialista vale 1,0
 *    por definição: era um teste de uma amostra contra o teto, disfarçado de
 *    comparação pareada. Não há controle concorrente, não há sensibilidade de
 *    ensaio e não há como checar a suposição de constância — os três requisitos
 *    que a literatura de não-inferioridade (ICH E10, guia de NI da FDA) exige.
 *    A hipótese do PRÓPRIO pré-registro é outra: média(RH) − média(HH) > −δ,
 *    onde HH é o desacordo entre dois especialistas humanos na mesma interface.
 *
 * 2. SEM BANDA HH, NÃO EXISTE MARGEM. O δ=0,10 estava fixo no config como se
 *    fosse margem oficial, mas o pré-registro diz textualmente que 0,10 é
 *    placeholder de smoke test e que o δ definitivo sai da banda HH. Pior:
 *    δ=0,10 contra teto 1,0 equivale a exigir 90% de recall, e as campanhas
 *    anteriores do projeto mediram 0,24 a 0,38. O veredito "inferior" estava
 *    decidido antes de a campanha começar.
 *
 * 3. `Math.random()` SEM SEMENTE e SEM CLUSTER. Não reproduzia bit a bit, e
 *    tratava 24 problemas do mesmo template de mass production como 24
 *    observações independentes, o que estreita o IC artificialmente.
 *
 * Aqui o veredito é RECUSADO por construção enquanto não houver banda HH. É a
 * regra do pré-registro (§6: "sem HH o veredito é inconclusivo por construção"),
 * e é o que impede o experimento de afirmar mais do que mediu.
 */

import {
  mulberry32,
  mean,
  percentile,
  bootstrapCI,
  wilsonCI,
  nonInferiority,
} from "../../stats.js";

export { mulberry32, mean, percentile, bootstrapCI, wilsonCI };

const round = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);

/**
 * IC bootstrap de cluster UNILATERAL para a média.
 *
 * Não-inferioridade é hipótese de um lado só: interessa o limite INFERIOR. A
 * versão anterior usava percentis 2,5% e 97,5% (bicaudal) e chamava o resultado
 * de α=0,05, o que na prática é um teste unilateral a 2,5%. É conservador, então
 * não invalida, mas o texto precisa dizer o que está fazendo. Aqui o IC
 * unilateral a 95% é explícito, e o bicaudal segue reportado ao lado.
 *
 * @param {Array<{value:number, cluster:string|number}>} rows
 */
export function icUnilateral(rows, opts = {}) {
  const { iterations = 10000, seed = 42, alpha = 0.05 } = opts;
  const limpos = rows.filter((d) => Number.isFinite(d.value));
  if (!limpos.length) return { mean: NaN, lower: NaN, upper: NaN, n: 0, nClusters: 0 };
  const clusters = [...new Set(limpos.map((d) => d.cluster))];
  const porCluster = new Map(clusters.map((c) => [c, limpos.filter((d) => d.cluster === c)]));
  const rng = mulberry32(seed);
  const medias = [];
  for (let b = 0; b < iterations; b++) {
    const amostra = [];
    for (let k = 0; k < clusters.length; k++) {
      const c = clusters[Math.floor(rng() * clusters.length)];
      amostra.push(...porCluster.get(c));
    }
    if (amostra.length) medias.push(mean(amostra.map((d) => d.value)));
  }
  medias.sort((a, b) => a - b);
  const m = mean(limpos.map((d) => d.value));
  return {
    mean: round(m),
    lowerUnilateral95: round(percentile(medias, alpha)),
    lower: round(percentile(medias, alpha / 2)),
    upper: round(percentile(medias, 1 - alpha / 2)),
    sd: round(Math.sqrt(mean(limpos.map((d) => (d.value - m) ** 2)))),
    n: limpos.length,
    nClusters: clusters.length,
    // Com poucos clusters o bootstrap é degenerado: reamostrar 1 problema devolve
    // sempre o mesmo problema, o IC colapsa na média e um intervalo de largura
    // zero passa por precisão. O número sai, mas marcado.
    confiavel: clusters.length >= (opts.minClusters ?? 10),
    minClusters: opts.minClusters ?? 10,
    iterations,
    seed,
  };
}

/**
 * Veredito de não-inferioridade — SÓ com banda humano-humano.
 *
 * @param {Array<{value:number, cluster:string|number}>} rh  robô × especialista
 * @param {Array<{value:number, cluster:string|number}>} hh  especialista × especialista
 */
export function vereditoNaoInferioridade(rh, hh, opts = {}) {
  const { margin = null, seed = 42, iterations = 10000, minClusters = 10 } = opts;
  const descritivo = icUnilateral(rh, { seed, iterations });

  if (!hh || hh.length === 0) {
    return {
      verdict: "inconclusivo_sem_banda_hh",
      motivo:
        "Não existe banda humano-humano: o corpus tem um único grafo de especialista por exercício. " +
        "Sem um segundo autor no CTAT não há régua de desacordo humano e a margem δ não pode ser derivada. " +
        "Pré-registro §6 e Emenda 1.2: o veredito é inconclusivo POR CONSTRUÇÃO, e o que se reporta é o descritivo.",
      descritivoRH: descritivo,
      margin: null,
      bandaHH: null,
    };
  }

  // δ derivado da banda HH quando não vier fixado (Emenda 1.2: δ = desvio-padrão
  // da banda direcional). Exige ≥3 especialistas para ser estimável com sentido.
  const hhIC = icUnilateral(hh, { seed, iterations });
  const delta = margin ?? hhIC.sd;

  const dados = [
    ...hh.map((d) => ({ value: d.value, exercise: d.cluster, pairType: "HH" })),
    ...rh.map((d) => ({ value: d.value, exercise: d.cluster, pairType: "RH" })),
  ];
  const ni = nonInferiority(dados, { margin: delta, iterations, seed });
  return {
    ...ni,
    verdict: descritivo.nClusters >= minClusters ? ni.verdict : "inconclusivo_poder_insuficiente",
    descritivoRH: descritivo,
    bandaHH: hhIC,
    margemDerivadaDaBanda: margin == null,
  };
}

/**
 * Correção de Holm (step-down) — Emenda 2.2 do pré-registro, adotada a partir da
 * campanha 2 e abandonada pela versão anterior deste módulo. Sem ela, 7 métricas
 * × 3 braços × N domínios geram falso-positivo por construção.
 */
export function holm(pvalores, alpha = 0.05) {
  // p nulo (comparação sem poder) não entra na família: corrigir um p inexistente
  // produziria significância a partir de nada.
  const validos = pvalores.map((p, i) => ({ p, i })).filter((x) => Number.isFinite(x.p));
  const idx = validos.sort((a, b) => a.p - b.p);
  const m = idx.length;
  const ajustados = new Array(pvalores.length).fill(null);
  let maxAte = 0;
  idx.forEach((item, k) => {
    const aj = Math.min(1, (m - k) * item.p);
    maxAte = Math.max(maxAte, aj); // monotonicidade do step-down
    ajustados[item.i] = round(maxAte);
  });
  return ajustados.map((p, i) => ({
    pOriginal: Number.isFinite(pvalores[i]) ? round(pvalores[i]) : null,
    pHolm: p,
    significativo: Number.isFinite(p) ? p < alpha : false,
    avaliado: Number.isFinite(p),
  }));
}

/**
 * p-valor bootstrap bicaudal da diferença de médias entre dois braços,
 * reamostrando CLUSTERS (problemas), com semente. Usado para RQ2.
 */
export function pDiferencaBracos(a, b, opts = {}) {
  const { iterations = 10000, seed = 42, minClusters = 5 } = opts;
  const clustersA = [...new Set(a.map((d) => d.cluster))];
  const clustersB = [...new Set(b.map((d) => d.cluster))];

  // 2026-08-21: com 1 cluster por braço o bootstrap reamostra sempre o mesmo
  // problema, toda reamostra tem a mesma diferença, e o p sai 0 — o executor
  // chegou a imprimir "significativo" para um smoke de UM exercício. p só existe
  // com clusters suficientes para haver o que reamostrar.
  if (clustersA.length < minClusters || clustersB.length < minClusters) {
    return {
      diff: round(mean(a.map((d) => d.value)) - mean(b.map((d) => d.value))),
      p: null,
      confiavel: false,
      motivo: `clusters insuficientes para bootstrap (${clustersA.length} e ${clustersB.length}, mínimo ${minClusters})`,
      nClusters: [clustersA.length, clustersB.length],
      iterations,
      seed,
    };
  }
  const porA = new Map(clustersA.map((c) => [c, a.filter((d) => d.cluster === c)]));
  const porB = new Map(clustersB.map((c) => [c, b.filter((d) => d.cluster === c)]));
  const obs = mean(a.map((d) => d.value)) - mean(b.map((d) => d.value));
  const rng = mulberry32(seed);
  const difs = [];
  for (let i = 0; i < iterations; i++) {
    const sa = [];
    for (let k = 0; k < clustersA.length; k++)
      sa.push(...porA.get(clustersA[Math.floor(rng() * clustersA.length)]));
    const sb = [];
    for (let k = 0; k < clustersB.length; k++)
      sb.push(...porB.get(clustersB[Math.floor(rng() * clustersB.length)]));
    difs.push(mean(sa.map((d) => d.value)) - mean(sb.map((d) => d.value)));
  }
  // p bicaudal por inversão do IC: proporção de reamostras do lado oposto ao observado.
  const centradas = difs.map((d) => d - obs);
  const extremos = centradas.filter((d) => Math.abs(d) >= Math.abs(obs)).length;
  return {
    diff: round(obs),
    p: round(Math.min(1, (extremos + 1) / (iterations + 1))),
    confiavel: true,
    nClusters: [clustersA.length, clustersB.length],
    iterations,
    seed,
  };
}

/**
 * Agrega uma métrica ao longo dos problemas, EXCLUINDO os não-aplicáveis em vez
 * de contá-los como acerto. Reporta quantos saíram e por quê — a auditoria mostrou
 * que contar caso vazio como 1,00 é o que fabrica resultado favorável do nada.
 */
export function agregarMetrica(resultados, chave, opts = {}) {
  const linhas = [];
  const excluidos = [];
  for (const r of resultados) {
    const m = r.metrics?.[chave];
    if (!m) continue;
    if (m.applicable === false || !Number.isFinite(m.value)) {
      excluidos.push({ problema: r.caso, motivo: m.reason ?? "valor não finito" });
      continue;
    }
    linhas.push({ value: m.value, cluster: r.caso });
  }
  if (!linhas.length) {
    return {
      metrica: chave,
      aplicavel: 0,
      excluidos: excluidos.length,
      motivosExclusao: excluidos,
      ic: null,
    };
  }
  return {
    metrica: chave,
    aplicavel: linhas.length,
    excluidos: excluidos.length,
    motivosExclusao: excluidos,
    ic: icUnilateral(linhas, opts),
  };
}

/**
 * Taxa POOLED com IC de Wilson sobre o corpus inteiro — Emenda 1.1: a validade
 * dos extras é sempre agregada pooled, nunca por exercício (n≈3 por exercício é
 * ruído). A versão anterior fazia média por exercício ± desvio.
 */
export function taxaPooled(k, n) {
  return wilsonCI(k, n);
}
