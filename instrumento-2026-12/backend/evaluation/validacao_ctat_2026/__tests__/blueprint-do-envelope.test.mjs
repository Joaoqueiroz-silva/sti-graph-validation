/**
 * blueprint-do-envelope.test.mjs — o harness roda os agentes com o MESMO prompt
 * que a produção usa.
 *
 * Em 22/08 a produção passou a montar a tela ANTES do grafo (ordem do CTAT), e os
 * agentes 3a/3b/3c ganharam um bloco de prompt derivado dela: a lista ordenada de
 * campos, quais são de escolha fechada, e a regra forte de um passo por campo.
 *
 * Sem traduzir o Envelope A para esse mesmo blueprint, o harness rodaria os mesmos
 * agentes com instruções DIFERENTES das de produção — e o oráculo mediria um
 * comportamento que o produto não entrega. O Envelope A já traz o que é preciso:
 * são os campos da tela do especialista, lidos do HTML que o aluno vê.
 */

import { describe, it, expect } from "vitest";
import { blueprintDoEnvelopeA } from "../../simulate-students-real.js";
import { blocoDaTela } from "../../../agents/nodes/agents3-students.js";

const ENVELOPE_A = {
  problem: "Uma maquete usa escala 1:50.",
  components: [
    {
      id: "part1operatornumpulldownmenu",
      type: "dropdown",
      tipo: "menu-suspenso",
      descricao: "escolher a operação",
      opcoes: ["*", "/"],
    },
    {
      id: "part1answernum",
      type: "text",
      tipo: "campo-de-texto",
      descricao: "digitar o resultado",
    },
  ],
};

describe("tradução do Envelope A para o blueprint", () => {
  it("preserva a ordem e o id opaco do CTAT", () => {
    const bp = blueprintDoEnvelopeA(ENVELOPE_A);
    expect(bp.campos.map((c) => c.id)).toEqual(["part1operatornumpulldownmenu", "part1answernum"]);
  });

  it("campo com duas ou mais opções é escolha fechada", () => {
    const bp = blueprintDoEnvelopeA(ENVELOPE_A);
    expect(bp.campos[0].escolhaFechada).toBe(true);
    expect(bp.campos[0].opcoes).toEqual(["*", "/"]);
  });

  it("campo sem opções é digitação, e não ganha opções fantasma", () => {
    const bp = blueprintDoEnvelopeA(ENVELOPE_A);
    expect(bp.campos[1].escolhaFechada).toBe(false);
    expect(bp.campos[1].opcoes).toBeNull();
  });

  it("uma opção só não é escolha — não há alternativa para errar", () => {
    const bp = blueprintDoEnvelopeA({ components: [{ id: "x", opcoes: ["único"] }] });
    expect(bp.campos[0].escolhaFechada).toBe(false);
  });

  it("interface sem componentes devolve nulo, e o prompt fica como era", () => {
    expect(blueprintDoEnvelopeA({ components: [] })).toBeNull();
    expect(blueprintDoEnvelopeA({})).toBeNull();
    expect(blueprintDoEnvelopeA(null)).toBeNull();
  });
});

describe("o prompt resultante é o mesmo da produção", () => {
  it("o agente de erro ouve que errar o menu é erro conceitual", () => {
    const bp = blueprintDoEnvelopeA(ENVELOPE_A);
    const txt = blocoDaTela({ interfaceBlueprint: bp }, "erro");
    expect(txt).toMatch(/ERRO CONCEITUAL de verdade/);
    expect(txt).toMatch(/"part1operatornumpulldownmenu" \(\*\/\/\)/);
  });

  it("o agente do caminho recebe a regra de um passo por campo", () => {
    const bp = blueprintDoEnvelopeA(ENVELOPE_A);
    const txt = blocoDaTela({ interfaceBlueprint: bp }, "caminho");
    expect(txt).toMatch(/TODOS os 2 campos, ou seja 2 passos/);
    expect(txt).toMatch(/Passo 1 = campo "part1operatornumpulldownmenu"/);
  });
});
