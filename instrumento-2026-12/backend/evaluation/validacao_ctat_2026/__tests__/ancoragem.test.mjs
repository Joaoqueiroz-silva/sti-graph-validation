/**
 * ancoragem.test.mjs — trava a correção da fragilidade F1.
 *
 * F1, da metodologia (§1.1): "ancoragem misconception↔passo por índice inteiro;
 * 3a e 3b são chamadas LLM independentes → scaffold pode pousar no passo errado".
 *
 * O caso que dá sentido a tudo vem do 01watermelon: digitar `4` é a resposta
 * CERTA no passo do denominador e é ERRO no passo do numerador. Ancorar no passo
 * errado não é imprecisão de medida, é um tutor que acusa de errada uma resposta
 * correta.
 */

import { describe, it, expect } from "vitest";
import { ancorarMisconceptions } from "../../../agents/diagnostics/misconception-anchoring.js";

// Caminho do 01watermelon como o agente 3a o produziria.
const PASSOS = [
  { index: 1, kc: "IdenNumerator", result: "1" },
  { index: 2, kc: "IdenDenominator", result: "4" },
  { index: 3, kc: "DivNumLine", result: "4" },
  { index: 4, kc: "FindValueNumLine", result: "1/4" },
];

describe("ancoragem por conteúdo (modo de reanálise, não é o default)", () => {
  it("usa o KC quando ele identifica um passo só", () => {
    const erros = [{ id: "misc_a", kc: "FindValueNumLine", wrongAnswer: "0/4", step: 1 }];
    const { porPasso, diagnostico } = ancorarMisconceptions(PASSOS, erros, { modo: "conteudo" });
    // o 3b disse "passo 1"; o KC diz passo 4. O conteúdo vence.
    expect(porPasso[3]).toHaveLength(1);
    expect(porPasso[0]).toBeUndefined();
    expect(diagnostico.porFonte.kc).toBe(1);
  });

  it("tolera diferença de caixa e traço no nome do KC", () => {
    const erros = [{ id: "misc_b", kc: "iden-denominator", wrongAnswer: "1" }];
    const { porPasso } = ancorarMisconceptions(PASSOS, erros, { modo: "conteudo" });
    expect(porPasso[1]).toHaveLength(1);
  });

  it("desempata pelo índice declarado quando o KC aparece em vários passos", () => {
    const passos = [
      { index: 1, kc: "K", result: "1" },
      { index: 2, kc: "K", result: "2" },
      { index: 3, kc: "K", result: "3" },
    ];
    const { porPasso, diagnostico } = ancorarMisconceptions(
      passos,
      [{ id: "m", kc: "K", wrongAnswer: "9", step: 3 }],
      { modo: "conteudo" }
    );
    expect(porPasso[2]).toHaveLength(1);
    expect(diagnostico.porFonte["kc+indice"]).toBe(1);
  });

  it("cai no índice quando o erro não traz KC", () => {
    const { porPasso, diagnostico } = ancorarMisconceptions(
      PASSOS,
      [{ id: "m", wrongAnswer: "9", step: 2 }],
      { modo: "conteudo" }
    );
    expect(porPasso[1]).toHaveLength(1);
    expect(diagnostico.porFonte.indice).toBe(1);
  });

  it("prende no último passo quando o índice está fora da faixa, sem estourar", () => {
    const { porPasso, diagnostico } = ancorarMisconceptions(
      PASSOS,
      [{ id: "m", wrongAnswer: "9", step: 99 }],
      { modo: "conteudo" }
    );
    expect(porPasso[3]).toHaveLength(1);
    expect(diagnostico.porFonte.clamp).toBe(1);
  });
});

describe("o defeito que F1 causava", () => {
  it("o modo índice pousa o erro no passo errado; o modo conteúdo corrige", () => {
    // O 3b diz: "no passo 1 o aluno digita 4". Mas o KC que ele declara é o do
    // denominador, que no caminho do 3a é o passo 2. No passo 1, `4` seria erro;
    // no passo 2, `4` é a RESPOSTA CERTA.
    const erro = [{ id: "misc_troca", kc: "IdenDenominator", wrongAnswer: "4", step: 1 }];

    const porIndice = ancorarMisconceptions(PASSOS, erro, { modo: "indice" });
    expect(porIndice.porPasso[0]).toHaveLength(1); // pousou no passo do numerador

    const porConteudo = ancorarMisconceptions(PASSOS, erro, { modo: "conteudo" });
    // o KC leva ao passo 2, onde `4` é a resposta certa → o erro é REJEITADO
    expect(porConteudo.diagnostico.rejeitadasIgualAResposta).toBe(1);
    expect(Object.keys(porConteudo.porPasso)).toHaveLength(0);
  });

  it("rejeita erro cujo valor é a resposta certa do passo, em vez de compilar", () => {
    const erros = [
      { id: "bom", kc: "IdenNumerator", wrongAnswer: "7" },
      { id: "ruim", kc: "IdenNumerator", wrongAnswer: "1" }, // `1` é a resposta certa do passo 1
    ];
    const { porPasso, diagnostico } = ancorarMisconceptions(PASSOS, erros, { modo: "conteudo" });
    expect(porPasso[0]).toHaveLength(1);
    expect(porPasso[0][0].id).toBe("bom");
    expect(diagnostico.rejeitadasIgualAResposta).toBe(1);
  });
});

describe("o diagnóstico é auditável", () => {
  it("conta quanto da ancoragem foi por conteúdo e quanto por posição", () => {
    const erros = [
      { id: "a", kc: "IdenNumerator", wrongAnswer: "7" },
      { id: "b", kc: "DivNumLine", wrongAnswer: "9" },
      { id: "c", wrongAnswer: "8", step: 2 },
      { id: "d", wrongAnswer: "6", step: 40 },
    ];
    const { diagnostico } = ancorarMisconceptions(PASSOS, erros, { modo: "conteudo" });
    expect(diagnostico.total).toBe(4);
    expect(diagnostico.porConteudo).toBe(2);
    expect(diagnostico.porFonte.indice).toBe(1);
    expect(diagnostico.porFonte.clamp).toBe(1);
    expect(diagnostico.ancoradas).toBe(4);
  });

  it("não quebra com caminho vazio", () => {
    const { porPasso, diagnostico } = ancorarMisconceptions([], [{ id: "x", wrongAnswer: "1" }], {
      modo: "conteudo",
    });
    expect(Object.keys(porPasso)).toHaveLength(0);
    expect(diagnostico.total).toBe(1);
  });
});

describe("o default é o índice, e isso é resultado medido", () => {
  it("sem opts, ancora pelo índice declarado, não pelo KC", () => {
    // KC aponta para o passo 2; índice declarado é 1. O default segue o índice.
    const { porPasso, diagnostico } = ancorarMisconceptions(PASSOS, [
      { id: "m", kc: "IdenDenominator", wrongAnswer: "9", step: 1 },
    ]);
    expect(porPasso[0]).toHaveLength(1);
    expect(diagnostico.modo).toBe("indice");
    expect(diagnostico.porFonte.indice).toBe(1);
  });

  it("a rejeição vem ligada por padrão e pode ser desligada para reanálise", () => {
    const erro = [{ id: "m", wrongAnswer: "1", step: 1 }]; // `1` é a resposta certa do passo 1
    expect(ancorarMisconceptions(PASSOS, erro).diagnostico.rejeitadasIgualAResposta).toBe(1);
    const sem = ancorarMisconceptions(PASSOS, erro, { rejeitarIgualAResposta: false });
    expect(sem.diagnostico.rejeitadasIgualAResposta).toBe(0);
    expect(sem.porPasso[0]).toHaveLength(1);
  });
});
