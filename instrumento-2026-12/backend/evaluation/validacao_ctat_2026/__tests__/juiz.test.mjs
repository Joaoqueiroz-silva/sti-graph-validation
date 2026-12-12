/**
 * juiz.test.mjs — trava o cegamento e a calibração do juiz de Q5.
 *
 * O executor anterior chamava o juiz passando SÓ os extras do robô: sem itens do
 * especialista e sem distratores, não havia cegamento (tudo vinha da mesma
 * origem) nem controle negativo. E a auditoria de 10/07/2026 já tinha medido a
 * falha na fronteira fina: 24 de 24 formas equivalentes da resposta correta
 * aprovadas como misconception válida.
 */

import { describe, it, expect } from "vitest";
import {
  distratores,
  guardaAncora,
  montarItens,
  julgarProblema,
  validadeDoJuiz,
  agregarJulgamentos,
  embaralhar,
} from "../src/judge.js";

describe("distratores da Emenda 2.3", () => {
  it("gera os quatro para uma fração, incluindo o difícil", () => {
    const d = distratores("1/4");
    const fontes = d.map((x) => x.source);
    expect(fontes).toContain("distrator-correta");
    expect(fontes).toContain("distrator-equivalente");
    expect(fontes).toContain("distrator-absurdo");
    expect(fontes).toContain("distrator-impossivel");
    expect(d.find((x) => x.source === "distrator-equivalente").candidate).toBe("2/8");
  });

  it("o distrator equivalente tem a MESMA âncora da resposta certa", () => {
    expect(guardaAncora("2/8", "1/4")).toBe(true);
    expect(guardaAncora("0.25", "1/4")).toBe(true);
    expect(guardaAncora("1/3", "1/4")).toBe(false);
  });
});

describe("montagem cega", () => {
  it("mistura as origens e deduplica por âncora", () => {
    const itens = montarItens({
      extrasRobo: ["1/3", "0/4"],
      conceituaisEspecialista: ["1/3", "4"], // "1/3" repetido: a 1ª origem vence
      respostaCorreta: "1/4",
    });
    const chaves = itens.map((i) => i.candidate);
    expect(new Set(chaves).size).toBe(chaves.length);
    expect(itens.find((i) => i.candidate === "1/3").source).toBe("robo-extra");
    expect(itens.some((i) => i.source === "especialista")).toBe(true);
    expect(itens.some((i) => i.source.startsWith("distrator"))).toBe(true);
  });

  it("o embaralhamento é semeado (reprodutível) mas não é a ordem de entrada", () => {
    const base = ["a", "b", "c", "d", "e", "f", "g", "h"];
    expect(embaralhar(base, 7)).toEqual(embaralhar(base, 7));
    expect(embaralhar(base, 7)).not.toEqual(base);
  });
});

describe("julgamento com juiz falso", () => {
  /** Juiz que aprova tudo — o pior caso, um carimbo. */
  const carimbo = async (_p, _c, candidate) => ({
    candidate,
    valid: true,
    category: "valida_conceitual",
    reason: "",
  });
  /** Juiz que discrimina: rejeita a resposta certa e o absurdo, aprova o resto. */
  const bom = async (_p, correta, candidate) => {
    const ruim = candidate === correta || candidate === "987654" || candidate.startsWith("-");
    return {
      candidate,
      valid: !ruim,
      category: ruim ? "implausivel" : "valida_conceitual",
      reason: "",
    };
  };

  const base = {
    problema: "Brittany comeu 1/4 da melancia.",
    respostaCorreta: "1/4",
    extrasRobo: ["1/3", "0/4"],
    conceituaisEspecialista: ["4", "1"],
  };

  it("a guarda por âncora derruba o equivalente mesmo com o juiz aprovando", async () => {
    const r = await julgarProblema({ ...base, opts: { judge: carimbo } });
    const eq = r.julgamentos.find((j) => j.source === "distrator-equivalente");
    expect(eq.cru.valid).toBe(true); // o LLM aprovou, como em julho
    expect(eq.valid).toBe(false); // a guarda determinística corrigiu
    expect(eq.category).toBe("na_verdade_correta");
    expect(eq.guardaDisparou).toBe(true);
  });

  it("expõe um juiz-carimbo em vez de deixar o número passar", async () => {
    const r = await julgarProblema({ ...base, opts: { judge: carimbo } });
    // com a guarda, só o equivalente e a própria resposta correta caem;
    // absurdo e impossível seguem aprovados → o juiz não discrimina
    expect(r.validadeDoJuiz.rejeicaoLLMSozinho).toBe(0);
    expect(r.validadeDoJuiz.rejeicaoComGuarda).toBeLessThan(0.75);
  });

  it("um juiz que discrimina aparece com taxa alta de rejeição de distratores", async () => {
    const r = await julgarProblema({ ...base, opts: { judge: bom } });
    expect(r.validadeDoJuiz.rejeicaoComGuarda).toBe(1);
    expect(r.validadeDoJuiz.aprovacaoEspecialista).toBe(1);
    expect(r.validadeDoJuiz.discrimina).toBe(true);
    expect(r.validadeDoJuiz.fronteiraFinaLLMAcertou).toBe(false); // o LLM sozinho errou; a guarda salvou
  });

  it("Q5 mede só os extras do robô, e é não-aplicável quando não há extra", async () => {
    const r = await julgarProblema({ ...base, opts: { judge: bom } });
    expect(r.q5.applicable).toBe(true);
    expect(r.q5.value).toBe(1);

    const semExtra = await julgarProblema({ ...base, extrasRobo: [], opts: { judge: bom } });
    expect(semExtra.q5.applicable).toBe(false);
    expect(semExtra.q5.value).toBeNull();
  });
});

describe("agregação do corpus", () => {
  it("usa Wilson pooled, não média por exercício", async () => {
    const bom = async (_p, correta, candidate) => ({
      candidate,
      valid: !(candidate === correta || candidate === "987654" || candidate.startsWith("-")),
      category: "x",
      reason: "",
    });
    const p1 = await julgarProblema({
      problema: "a",
      respostaCorreta: "1/4",
      extrasRobo: ["1/3"],
      conceituaisEspecialista: ["4"],
      opts: { judge: bom },
    });
    const p2 = await julgarProblema({
      problema: "b",
      respostaCorreta: "2/5",
      extrasRobo: ["5/2"],
      conceituaisEspecialista: ["5"],
      opts: { judge: bom },
    });
    const ag = agregarJulgamentos([p1, p2]);
    expect(ag.pooled["robo-extra"].n).toBe(2);
    expect(ag.pooled["robo-extra"].lower).toBeLessThan(1);
    expect(ag.validadeDoJuizCorpus.rejeicaoDistratoresComGuarda.p).toBe(1);
    expect(ag.validadeDoJuizCorpus.guardaDisparou).toBeGreaterThan(0);
  });
});
