/**
 * reanalise-ordem-variante.test.mjs — regressão da auditoria de 2026-12-12 (Emenda 6).
 *
 * O reanalisador recalcula uma campanha JÁ GRAVADA nas duas referências. Não há
 * campanha bruta versionada para testá-lo (os 44 MB de 24/08 ficaram fora do
 * Git), então este teste fabrica uma no formato que `gravarCampanha` grava, com
 * um robô cujo grafo é o próprio gabarito da variante certa, e exige o que tem
 * de sair: 1,00 na referência nova, menos que isso na legada.
 */

import { describe, it, expect } from "vitest";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { construirEnvelopes, listarProblemas } from "../src/envelopes.js";
import { q3aEstados } from "../src/metrics.js";
import { reanalisarCampanha, resumir, roboDoResumo } from "../src/reanalisar-ordem-variante.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir618 = path.resolve(__dirname, "../dominio_09_fracoes_equivalentes_6_18");

/** Uma campanha em que o robô devolveu, em toda réplica, o gabarito da referência nova. */
function campanhaDoGabarito(dir) {
  const resultados = listarProblemas(dir).casos.map((c) => {
    const base = { caso: c.caso, camposDaInterface: c.camposDaInterface, semantica: c.semantica };
    const novo = construirEnvelopes(c.brdPath, c.manifesto, base);
    const legado = construirEnvelopes(c.brdPath, c.manifesto, { ...base, referencia: "legada" });
    const resumoRobo = {
      // só os passos do aluno: é o que o robô autora
      passos: novo.B.steps.filter((s) => !/^tutor/i.test(s.actor)).map((s) => s.key),
      misconceptions: novo.B.misconceptions
        .filter((m) => !m.mechanical)
        .map((m) => ({ chave: m.key, valor: m.wrongAnswer, passo: m.stepKey })),
      dicasPorPasso: {},
    };
    return {
      caso: c.caso,
      estado: "ok",
      metrics: { q3a: q3aEstados(legado.B, roboDoResumo(resumoRobo)) },
      runs: [1, 2, 3].map((replica) => ({ replica, estado: "ok", resumoRobo })),
    };
  });
  return { braco: "fabricado", manifesto: { dominio: "6_18" }, resultados };
}

describe("reanálise de ordem e variante sobre uma campanha gravada", () => {
  const { problemas, deixaramDeSerAptos } = reanalisarCampanha(campanhaDoGabarito(dir618), dir618);

  it("lê os 20 problemas do 6.18 e lista os dez que deixam de ser aptos", () => {
    expect(problemas.length).toBe(20);
    expect(deixaramDeSerAptos.length).toBe(10);
    expect(problemas.filter((p) => p.aptoNaEmenda6).length).toBe(10);
  });

  it("o gabarito da variante certa tira 1,00 na referência nova e menos que isso na legada", () => {
    for (const p of problemas) {
      expect(p.q3aNovo, p.caso).toBe(1);
      expect(p.q3aPorPassoNaOrdemAceita, p.caso).toBe(1);
      expect(p.q3aLegado, p.caso).toBeLessThan(1);
      expect(p.exato, p.caso).toBe(true);
    }
    expect(resumir(problemas, "q3aLegado").media).toBeLessThan(0.6);
  });

  it("recalcula o Q3a legado igual ao que a campanha gravou", () => {
    for (const p of problemas) expect(p.q3aLegado, p.caso).toBe(p.q3aGravado);
  });

  it("Q2 só é reportado, na referência nova, para problema apto", () => {
    for (const p of problemas) {
      if (p.aptoNaEmenda6) expect(p.q2Novo, p.caso).toBe(1);
      else expect(p.q2Novo, p.caso).toBe(null);
    }
    const r = resumir(problemas, "q2Novo", { soAptos: true });
    expect(r).toMatchObject({ media: 1, n: 10 });
  });
});
