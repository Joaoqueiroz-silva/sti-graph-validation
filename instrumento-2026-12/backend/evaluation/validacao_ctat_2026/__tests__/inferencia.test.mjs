/**
 * inferencia.test.mjs — trava as regras estatísticas que a versão anterior
 * quebrava: reprodutibilidade, cluster, unilateralidade, Holm e, principalmente,
 * a recusa de emitir veredito sem banda humano-humano.
 */

import { describe, it, expect } from "vitest";
import {
  icUnilateral,
  vereditoNaoInferioridade,
  holm,
  pDiferencaBracos,
  agregarMetrica,
  taxaPooled,
} from "../src/stats.js";

const linhas = (vals, prefixo = "p") =>
  vals.map((v, i) => ({ value: v, cluster: `${prefixo}${i + 1}` }));

describe("bootstrap semeado e por cluster", () => {
  it("é reproduzível bit a bit com a mesma semente", () => {
    const dados = linhas([0.2, 0.4, 0.33, 0.5, 0.25, 0.6, 0.1, 0.45]);
    const a = icUnilateral(dados, { seed: 42, iterations: 3000 });
    const b = icUnilateral(dados, { seed: 42, iterations: 3000 });
    expect(a).toEqual(b);
  });

  it("sementes diferentes dão resultados diferentes (o RNG está mesmo em uso)", () => {
    const dados = linhas([0.2, 0.4, 0.33, 0.5, 0.25, 0.6, 0.1, 0.45]);
    const a = icUnilateral(dados, { seed: 1, iterations: 3000 });
    const b = icUnilateral(dados, { seed: 999, iterations: 3000 });
    expect(a.lowerUnilateral95).not.toBe(b.lowerUnilateral95);
  });

  it("reamostra CLUSTERS: réplicas do mesmo problema não viram observações independentes", () => {
    // Mesmos 24 valores. À esquerda, 24 problemas distintos. À direita, 8
    // problemas com 3 réplicas idênticas cada. O segundo tem menos informação e
    // o IC precisa refletir isso.
    const vals = [0.2, 0.4, 0.6, 0.3, 0.5, 0.7, 0.25, 0.45];
    const independentes = linhas(vals.flatMap((v) => [v, v, v]));
    const agrupados = vals.flatMap((v, i) =>
      [1, 2, 3].map(() => ({ value: v, cluster: `p${i + 1}` }))
    );
    const a = icUnilateral(independentes, { seed: 42, iterations: 4000 });
    const b = icUnilateral(agrupados, { seed: 42, iterations: 4000 });
    expect(b.nClusters).toBe(8);
    expect(a.nClusters).toBe(24);
    const largA = a.upper - a.lower;
    const largB = b.upper - b.lower;
    expect(largB).toBeGreaterThan(largA);
  });

  it("o limite unilateral 95% é menos conservador que o bicaudal", () => {
    const r = icUnilateral(linhas([0.2, 0.4, 0.33, 0.5, 0.25, 0.6, 0.1, 0.45]), {
      seed: 42,
      iterations: 4000,
    });
    expect(r.lowerUnilateral95).toBeGreaterThan(r.lower);
  });
});

describe("veredito de não-inferioridade", () => {
  const rh = linhas([0.4, 0.35, 0.5, 0.45, 0.3, 0.55, 0.42, 0.38, 0.47, 0.41, 0.36, 0.44]);

  it("RECUSA emitir veredito sem banda humano-humano", () => {
    const v = vereditoNaoInferioridade(rh, null, { seed: 42 });
    expect(v.verdict).toBe("inconclusivo_sem_banda_hh");
    expect(v.margin).toBeNull();
    expect(v.motivo).toMatch(/segundo autor|banda humano-humano/i);
    // ainda assim entrega o descritivo, que é o que o pré-registro permite reportar
    expect(v.descritivoRH.mean).toBeGreaterThan(0);
    expect(Number.isFinite(v.descritivoRH.lowerUnilateral95)).toBe(true);
  });

  it("com banda HH, emite veredito e deriva δ do desvio da banda", () => {
    const hh = linhas([0.75, 0.8, 0.7, 0.85, 0.78, 0.72, 0.81, 0.76, 0.79, 0.83, 0.74, 0.77], "h");
    const v = vereditoNaoInferioridade(rh, hh, { seed: 42 });
    expect(["superior", "nao-inferior", "inferior", "inconclusivo"]).toContain(v.verdict);
    expect(v.margemDerivadaDaBanda).toBe(true);
    expect(v.bandaHH.n).toBe(12);
  });

  it("marca poder insuficiente com poucos clusters", () => {
    const poucos = linhas([0.4, 0.5, 0.3]);
    const hh = linhas([0.8, 0.75, 0.82], "h");
    expect(vereditoNaoInferioridade(poucos, hh, { seed: 42 }).verdict).toBe(
      "inconclusivo_poder_insuficiente"
    );
  });
});

describe("correção de Holm", () => {
  it("ajusta na ordem crescente e mantém monotonicidade", () => {
    const r = holm([0.01, 0.04, 0.03]);
    expect(r[0].pHolm).toBeCloseTo(0.03, 5); // 3 × 0,01
    expect(r[2].pHolm).toBeCloseTo(0.06, 5); // 2 × 0,03
    expect(r[1].pHolm).toBeCloseTo(0.06, 5); // 1 × 0,04 = 0,04, mas não pode cair
    expect(r[1].pHolm).toBeGreaterThanOrEqual(r[2].pHolm);
  });

  it("derruba significância que só existia sem correção", () => {
    const r = holm([0.003, 0.02, 0.04, 0.045]);
    expect(r[0].significativo).toBe(true); // 4 × 0,003 = 0,012
    expect(r[1].significativo).toBe(false); // 3 × 0,02 = 0,06
  });
});

describe("comparação entre braços", () => {
  it("é determinística e devolve p bicaudal", () => {
    const a = linhas([0.5, 0.55, 0.6, 0.52, 0.58, 0.54, 0.57, 0.53, 0.59, 0.51]);
    const b = linhas([0.2, 0.25, 0.3, 0.22, 0.28, 0.24, 0.27, 0.23, 0.29, 0.21]);
    const r1 = pDiferencaBracos(a, b, { seed: 42, iterations: 2000 });
    const r2 = pDiferencaBracos(a, b, { seed: 42, iterations: 2000 });
    expect(r1).toEqual(r2);
    expect(r1.diff).toBeGreaterThan(0.2);
    expect(r1.p).toBeLessThan(0.05);
  });
});

describe("agregação exclui, não premia", () => {
  const resultados = [
    { caso: "a", metrics: { q2: { value: 0.5, applicable: true } } },
    { caso: "b", metrics: { q2: { value: 0.25, applicable: true } } },
    {
      caso: "c",
      metrics: {
        q2: { value: null, applicable: false, reason: "o especialista não catalogou erro" },
      },
    },
    { caso: "d", metrics: { q2: { value: 0.75, applicable: true } } },
  ];

  it("o não-aplicável sai do denominador e o motivo fica registrado", () => {
    const a = agregarMetrica(resultados, "q2", { seed: 42, iterations: 2000 });
    expect(a.aplicavel).toBe(3);
    expect(a.excluidos).toBe(1);
    expect(a.motivosExclusao[0].problema).toBe("c");
    expect(a.ic.mean).toBeCloseTo(0.5, 3);
  });

  it("contar o não-aplicável como 1,00 mudaria a média — é o defeito que causou o 6.01", () => {
    const comoAntes = (0.5 + 0.25 + 1.0 + 0.75) / 4;
    const agora = agregarMetrica(resultados, "q2", { seed: 42, iterations: 500 }).ic.mean;
    expect(comoAntes).toBeCloseTo(0.625, 3);
    expect(agora).toBeLessThan(comoAntes);
  });
});

describe("taxa pooled com Wilson", () => {
  it("não devolve intervalo degenerado com n pequeno", () => {
    const w = taxaPooled(3, 3);
    expect(w.p).toBe(1);
    expect(w.lower).toBeLessThan(1);
    expect(w.lower).toBeGreaterThan(0.3);
  });
});

describe("guardas de poder (regressão do smoke de 21/08/2026)", () => {
  it("recusa p-valor com um único cluster por braço, em vez de devolver p=0", () => {
    const a = [{ value: 0.0, cluster: "x" }];
    const b = [{ value: 0.333, cluster: "x" }];
    const r = pDiferencaBracos(a, b, { seed: 42, iterations: 1000 });
    expect(r.p).toBeNull();
    expect(r.confiavel).toBe(false);
    expect(r.motivo).toMatch(/clusters insuficientes/);
    expect(r.diff).toBeCloseTo(-0.333, 3);
  });

  it("volta a calcular p quando há clusters suficientes", () => {
    const a = Array.from({ length: 6 }, (_, i) => ({ value: 0.2 + i * 0.01, cluster: `p${i}` }));
    const b = Array.from({ length: 6 }, (_, i) => ({ value: 0.6 + i * 0.01, cluster: `q${i}` }));
    const r = pDiferencaBracos(a, b, { seed: 42, iterations: 2000 });
    expect(r.confiavel).toBe(true);
    expect(r.p).toBeLessThan(0.05);
  });

  it("Holm ignora comparações sem poder em vez de inventar significância", () => {
    const r = holm([0.01, null, 0.04]);
    expect(r[1].pHolm).toBeNull();
    expect(r[1].significativo).toBe(false);
    expect(r[1].avaliado).toBe(false);
    // a família passa a ter 2 comparações, não 3
    expect(r[0].pHolm).toBeCloseTo(0.02, 5);
  });

  it("o IC marca quando o bootstrap não tem clusters para reamostrar", () => {
    const um = icUnilateral([{ value: 0.5, cluster: "unico" }], { seed: 42, iterations: 500 });
    expect(um.confiavel).toBe(false);
    expect(um.upper - um.lower).toBe(0); // intervalo degenerado, como esperado
    const muitos = icUnilateral(
      Array.from({ length: 12 }, (_, i) => ({ value: 0.3 + i * 0.02, cluster: `p${i}` })),
      { seed: 42, iterations: 2000 }
    );
    expect(muitos.confiavel).toBe(true);
    expect(muitos.upper - muitos.lower).toBeGreaterThan(0);
  });
});
