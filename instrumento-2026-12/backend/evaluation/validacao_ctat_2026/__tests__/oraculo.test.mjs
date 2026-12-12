/**
 * oraculo.test.mjs — o teste que faltava.
 *
 * Um instrumento de medida precisa passar em dois casos-limite antes de medir
 * qualquer coisa:
 *
 *   ORÁCULO POSITIVO — um robô cujo grafo é cópia do grafo do especialista tem
 *   que tirar nota máxima. Se não tira, a métrica está medindo outra coisa.
 *
 *   ORÁCULO NEGATIVO — um robô que não prevê erro nenhum não pode tirar nota
 *   máxima. Se tira, a métrica premia o vazio e um sistema pior ganha do melhor.
 *
 * A versão anterior das métricas reprovava nos DOIS: com robô-cópia dava
 * Q1=falso, Q3b=0,00 e Q4=0,00; com robô-vazio dava Q3b=1,00, Q3c=1,00 e
 * Q4=1,00. Este arquivo trava os quatro defeitos (D1 a D4 da auditoria de
 * 21/08/2026) e a regra de "não pontuar por vacuidade".
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseBrdToExpertNeutral, parseBrdToRobotInput } from "../../parse-ctat-brd.js";
import { authorGraphForInterface } from "../../author-graph.js";
import { normalizeEducaoff, normalizeNeutral } from "../../schema.js";
import {
  q1Integridade,
  q2Cobertura,
  q3aEstados,
  q3bErrosNoLugar,
  q3cDicasNoLugar,
  q4Remediacao,
} from "../src/metrics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ───────────────────────── caso sintético controlado ─────────────────────────
// Três passos com respostas distintas, dois erros conceituais ancorados em
// passos diferentes, dicas em dois passos. Tudo distinto de propósito: aqui a
// resposta certa é conhecida exatamente, então o oráculo pode ser EXATO.
const ESPECIALISTA = normalizeNeutral({
  meta: { source: "ctat", problem: "Sintético" },
  steps: [
    { answer: "5", kc: "kc_denominador", order: 1 },
    { answer: "2", kc: "kc_numerador", order: 2 },
    { answer: "2/5", kc: "kc_fracao", order: 3 },
  ],
  misconceptions: [
    {
      wrongAnswer: "5/2",
      stepKey: "2/5",
      feedback: "Você inverteu numerador e denominador ao montar a fração.",
      mechanical: false,
    },
    {
      wrongAnswer: "7",
      stepKey: "5",
      feedback: "Você somou as partes em vez de contar o total de partes iguais.",
      mechanical: false,
    },
    {
      wrongAnswer: "-1",
      stepKey: "5",
      feedback: "Clique sobre um ponto da reta.",
      mechanical: true,
    },
  ],
  transitions: [
    { from: "START", to: "5", role: "correct" },
    { from: "5", to: "2", role: "correct" },
    { from: "2", to: "2/5", role: "correct" },
    { from: "2/5", to: "GOAL", role: "correct" },
  ],
  hints: [
    { stepKey: "5", level: 1, text: "Em quantas partes iguais o inteiro foi dividido?" },
    { stepKey: "5", level: 2, text: "Conte as divisões da reta entre 0 e 1." },
    { stepKey: "2/5", level: 1, text: "Monte a fração com o que você já encontrou." },
  ],
});

const INTERFACE = {
  id: "sintetico",
  problem: "Sintético",
  profile: "reader",
  difficulty: "medium",
  correctAnswer: "2/5",
  knowledgeComponents: [
    { id: "kc_denominador", name: "Identificar o denominador" },
    { id: "kc_numerador", name: "Identificar o numerador" },
    { id: "kc_fracao", name: "Montar a fração" },
  ],
  components: [{ id: "numline", type: "numberline", label: "numline" }],
};

/** Traces de um robô que reproduz exatamente o que o especialista autorou. */
function tracesCopia() {
  return {
    correctPath: [
      { kc: "kc_denominador", action: "identificar denominador", result: "5" },
      { kc: "kc_numerador", action: "identificar numerador", result: "2" },
      { kc: "kc_fracao", action: "montar fração", result: "2/5" },
    ],
    misconceptions: [
      {
        step: 3,
        id: "misc_inversao_num_den",
        type: "conceptual_error",
        wrongAnswer: "5/2",
        description: "inverte numerador e denominador",
        feedback: "Você inverteu numerador e denominador ao montar a fração.",
        severity: "moderate",
      },
      {
        step: 1,
        id: "misc_soma_partes",
        type: "conceptual_error",
        wrongAnswer: "7",
        description: "soma as partes",
        feedback: "Você somou as partes em vez de contar o total de partes iguais.",
        severity: "moderate",
      },
    ],
    hints: [
      { step: 1, text: "Em quantas partes iguais o inteiro foi dividido?" },
      { step: 1, text: "Conte as divisões da reta entre 0 e 1." },
      { step: 3, text: "Monte a fração com o que você já encontrou." },
    ],
  };
}

/** Traces de um robô que resolve o problema mas não prevê erro nem dica. */
function tracesVazio() {
  return { correctPath: tracesCopia().correctPath, misconceptions: [], hints: [] };
}

const neutro = (traces) =>
  normalizeEducaoff(authorGraphForInterface(INTERFACE, traces), { source: "robo" });

describe("oráculo positivo — robô que copia o especialista", () => {
  const graph = authorGraphForInterface(INTERFACE, tracesCopia());
  const robo = normalizeEducaoff(graph, { source: "robo_copia" });

  it("Q1 aprova um grafo íntegro (regressão D1: audit.fatal não existe)", () => {
    const q1 = q1Integridade(graph);
    expect(q1.defeitos).toEqual([]);
    expect(q1.alucinacaoDura).toBe(false);
    expect(q1.value).toBe(1);
  });

  it("Q2 dá cobertura total quando o robô cobre todos os erros conceituais", () => {
    const q2 = q2Cobertura(ESPECIALISTA, robo);
    expect(q2.applicable).toBe(true);
    expect(q2.referencia).toBe(2); // a mecânica (-1) sai do denominador
    expect(q2.faltantes).toEqual([]);
    expect(q2.value).toBe(1);
  });

  it("Q3a: o caminho do especialista cabe inteiro no do robô", () => {
    expect(q3aEstados(ESPECIALISTA, robo).value).toBe(1);
  });

  it("Q3b dá 1,00 com os erros nos estados certos (regressão D2: stepKey null)", () => {
    const q3b = q3bErrosNoLugar(ESPECIALISTA, robo);
    expect(q3b.applicable).toBe(true);
    expect(q3b.errosCasados).toBe(2);
    expect(q3b.value).toBe(1);
  });

  it("Q3c dá 1,00 com dicas nos passos certos (regressão D3: hints em campo inexistente)", () => {
    const q3c = q3cDicasNoLugar(ESPECIALISTA, robo);
    expect(q3c.applicable).toBe(true);
    expect(q3c.passosAvaliados).toBe(2);
    expect(q3c.value).toBe(1);
  });

  it("Q4 aprova remediação específica e não reveladora (regressão D4: feedback descartado)", () => {
    const q4 = q4Remediacao(robo, INTERFACE.correctAnswer);
    expect(q4.applicable).toBe(true);
    expect(q4.avaliados).toBe(2);
    expect(q4.value).toBe(1);
  });
});

describe("oráculo negativo — robô sem nenhum erro previsto", () => {
  const graph = authorGraphForInterface(INTERFACE, tracesVazio());
  const robo = normalizeEducaoff(graph, { source: "robo_vazio" });

  it("Q2 dá zero, não um", () => {
    expect(q2Cobertura(ESPECIALISTA, robo).value).toBe(0);
  });

  it("Q3b NÃO pontua: sem erro coberto não há posição a avaliar", () => {
    const q3b = q3bErrosNoLugar(ESPECIALISTA, robo);
    expect(q3b.applicable).toBe(false);
    expect(q3b.value).toBeNull();
  });

  it("Q3c dá zero: o especialista pediu dica e o robô não pôs nenhuma", () => {
    const q3c = q3cDicasNoLugar(ESPECIALISTA, robo);
    expect(q3c.applicable).toBe(true);
    expect(q3c.value).toBe(0);
  });

  it("Q4 NÃO pontua: sem misconception não há remediação a avaliar", () => {
    const q4 = q4Remediacao(robo, INTERFACE.correctAnswer);
    expect(q4.applicable).toBe(false);
    expect(q4.value).toBeNull();
  });
});

describe("nenhuma métrica pontua por vacuidade", () => {
  it("Q2 marca não-aplicável quando o especialista não catalogou erro", () => {
    const semErro = normalizeNeutral({ ...ESPECIALISTA, misconceptions: [] });
    const q2 = q2Cobertura(semErro, neutro(tracesCopia()));
    expect(q2.applicable).toBe(false);
    expect(q2.value).toBeNull();
    expect(q2.reason).toMatch(/não catalogou/);
  });

  it("Q3c marca não-aplicável quando o especialista não tem dica", () => {
    const semDica = normalizeNeutral({ ...ESPECIALISTA, hints: [] });
    expect(q3cDicasNoLugar(semDica, neutro(tracesCopia())).applicable).toBe(false);
  });

  /**
   * 2026-08-22: este teste travava "texto repetido reprova o item". A auditoria
   * mostrou que a regra tinha dois defeitos, e os dois foram medidos:
   *
   *  - o especialista do CTAT REUSA a mesma buggyMessage entre misconceptions do
   *    mesmo problema, e tirava 0/11 aqui em 19 de 19 problemas do 8.12. Régua que
   *    reprova o autor de referência não mede qualidade;
   *  - a taxa cai MECANICAMENTE quando o catálogo cresce, então um braço que prevê
   *    o dobro de erros parecia "remediar pior" sem nenhum texto ter piorado. Foi
   *    exatamente o que produziu a falsa regressão de Q4 na campanha.
   *
   * Unicidade é propriedade do CONJUNTO, não do item. Continua medida e reportada
   * como `textoUnico`, fora do valor de Q4.
   */
  it("texto repetido não reprova o item, mas aparece em textoUnico", () => {
    const template = {
      ...neutro(tracesCopia()),
      misconceptions: [
        {
          key: "a",
          wrongAnswer: "5/2",
          stepKey: "2/5",
          mechanical: false,
          feedback: "Você contou as marcas errado, olhe de novo.",
        },
        {
          key: "b",
          wrongAnswer: "7",
          stepKey: "5",
          mechanical: false,
          feedback: "Você contou as marcas errado, olhe de novo.",
        },
      ],
    };
    const q4 = q4Remediacao(template, "2/5");
    expect(q4.value).toBe(1);
    expect(q4.textoUnico).toBe(0);
    expect(q4.porCriterio.especifico).toBeUndefined();
  });

  /**
   * A GUARDA MAIS IMPORTANTE DESTE ARQUIVO.
   *
   * Q4 não tem limiar objetivo: ela codifica suposições sobre o que é boa
   * remediação, e o especialista do CTAT viola várias delas por convenção própria
   * (reusa a mesma mensagem, endereça por imperativo sem pronome, explica usando o
   * valor correto depois do erro). Em 22/08 isso produziu um erro caro: Q4
   * reprovava o especialista em 19 de 19 problemas do 8.12 e uma queda de Q4 do
   * robô foi reportada como "regressão pedagógica" contra essa régua.
   *
   * A correção NÃO é afinar critérios até o especialista passar — isso seria
   * ajustar o instrumento a uma amostra. É aplicar o MESMO instrumento aos dois
   * lados e nunca reportar o número do robô sozinho. É o que a docstring de
   * q4Remediacao sempre prometeu e nunca fez.
   */
  it("Q4 é aplicável ao especialista com a MESMA função, em todo o corpus", async () => {
    const { listarProblemas, construirEnvelopes } = await import("../src/envelopes.js");
    const raiz = path.resolve(__dirname, "..");
    const dominios = fs.readdirSync(raiz).filter((d) => /^dominio_/.test(d));
    expect(dominios.length).toBeGreaterThan(0);

    for (const d of dominios) {
      const { casos } = listarProblemas(path.join(raiz, d));
      let comRegua = 0;
      for (const c of casos) {
        const { A, B } = construirEnvelopes(c.brdPath, c.manifesto, {
          caso: c.caso,
          camposDaInterface: c.camposDaInterface,
          semantica: c.semantica,
        });
        const r = q4Remediacao(
          normalizeNeutral(B, { source: "especialista" }),
          A.correctAnswer || ""
        );
        // A exigência é que a régua PRODUZA número para o especialista, não que ele
        // tire nota alta. Sem isso, o número do robô não tem contra o que ser lido.
        if (r.applicable && Number.isFinite(r.value)) comRegua++;
      }
      expect(comRegua, `${d}: nenhum problema com régua do especialista`).toBeGreaterThan(0);
    }
  }, 120_000);

  it("o par robô/especialista viaja junto na corrida, não só o robô", async () => {
    // Regressão direta do defeito: `metrics` tinha q4 e não tinha q4Especialista,
    // então o relatório só podia comparar o robô com um ideal implícito.
    const fonte = fs.readFileSync(path.resolve(__dirname, "../src/run.js"), "utf8");
    expect(fonte).toMatch(/q4Especialista: q4Remediacao\(envB, envA\.correctAnswer\)/);
    expect(fonte).toMatch(/"q4", "q4Especialista"/);
  });

  it("o texto do especialista do CTAT, em inglês, é aprovado", () => {
    // O critério de 2ª pessoa só conhecia pronomes em português e o corpus é em
    // inglês: o especialista tirava zero por IDIOMA, não por qualidade.
    const emIngles = {
      ...neutro(tracesCopia()),
      misconceptions: [
        {
          key: "a",
          wrongAnswer: "100",
          stepKey: "2/5",
          mechanical: false,
          feedback: "No, this is not correct. You are meant to use the number before any scaling.",
        },
      ],
    };
    expect(q4Remediacao(emIngles, "2/5").porCriterio.dirigido).toBe(1);
  });

  it("Q4 reprova remediação que entrega a resposta", () => {
    const vaza = {
      ...neutro(tracesCopia()),
      misconceptions: [
        {
          key: "a",
          wrongAnswer: "5/2",
          stepKey: "2/5",
          mechanical: false,
          feedback: "Quase. A resposta certa é 2/5, tente de novo com calma.",
        },
      ],
    };
    expect(q4Remediacao(vaza, "2/5").porCriterio.antiRevelacao).toBe(0);
  });
});

describe("oráculo sobre um .brd real do corpus (01watermelon)", () => {
  const xml = fs.readFileSync(
    path.join(__dirname, "../dominio_01_fracoes_reta_6_17/01watermelon/expert.brd"),
    "utf8"
  );
  const B = parseBrdToExpertNeutral(xml);
  const A = parseBrdToRobotInput(xml);

  it("o Envelope B do especialista ancora erros e dicas em estados", () => {
    expect(B.misconceptions.length).toBeGreaterThan(0);
    expect(B.misconceptions.every((m) => m.stepKey !== null)).toBe(true);
    expect(B.hints.length).toBeGreaterThan(0);
    expect(B.hints.every((h) => h.stepKey !== null)).toBe(true);
  });

  it("robô-cópia supera robô-vazio em cobertura e remediação", () => {
    const conceituais = B.misconceptions.filter((m) => !m.mechanical);
    const copia = {
      correctPath: B.steps.map((s, i) => ({ kc: `kc_${i + 1}`, action: "resp", result: s.answer })),
      misconceptions: conceituais.map((m, i) => ({
        step: 1,
        id: `misc_real_${i + 1}`,
        type: "conceptual_error",
        wrongAnswer: m.wrongAnswer,
        description: `erro ${i + 1}`,
        feedback: `Você respondeu ${m.wrongAnswer}. Reveja em quantas partes iguais o inteiro foi dividido no caso ${i + 1}.`,
        severity: "moderate",
      })),
      hints: [{ step: 1, text: "Conte as partes iguais da reta." }],
    };
    const vazio = { correctPath: copia.correctPath, misconceptions: [], hints: [] };

    const rc = normalizeEducaoff(authorGraphForInterface(A, copia), { source: "copia" });
    const rv = normalizeEducaoff(authorGraphForInterface(A, vazio), { source: "vazio" });

    expect(q2Cobertura(B, rc).value).toBe(1);
    expect(q2Cobertura(B, rv).value).toBe(0);
    expect(q4Remediacao(rc, A.correctAnswer).value).toBeGreaterThan(0);
    expect(q4Remediacao(rv, A.correctAnswer).applicable).toBe(false);
  });
});

describe("extração do enunciado (regressão da campanha piloto de 21/08/2026)", () => {
  const dom = (n) => path.join(__dirname, "..", n);

  it("lê o enunciado do .brd mesmo quando o campo não se chama 'statement'", async () => {
    const { listarProblemas, construirEnvelopes } = await import("../src/envelopes.js");
    const { casos } = listarProblemas(dom("dominio_05_fatores_escala_percentuais_8_12"));
    const c = casos.find((x) => x.caso === "CD sales");
    const e = construirEnvelopes(c.brdPath, c.manifesto, {
      caso: c.caso,
      camposDaInterface: c.camposDaInterface,
    });
    // no 8.12 o campo é `problemstatement`; o parser antigo devolvia null e o
    // executor caía no `description` do manifesto, que não tem a pergunta
    expect(e.usabilidade.fonteEnunciado).toBe("brd:problemstatement");
    expect(e.A.problem).toMatch(/Bruce Springtime/);
    expect(e.A.problem).toMatch(/what percentage/i); // a PERGUNTA veio junto
  });

  it("ignora campo de enunciado que não é renderizado na interface do aluno", async () => {
    const { listarProblemas, construirEnvelopes, camposDaInterface } =
      await import("../src/envelopes.js");
    const dir = dom("dominio_05_fatores_escala_percentuais_8_12");
    const campos = camposDaInterface(dir);
    expect(campos.has("problemstatement")).toBe(true);
    expect(campos.has("problemstatementparts")).toBe(false); // existe no .brd, não na tela
    const { casos } = listarProblemas(dir);
    const c = casos.find((x) => x.caso === "CD sales");
    const e = construirEnvelopes(c.brdPath, c.manifesto, {
      caso: c.caso,
      camposDaInterface: campos,
    });
    expect(e.usabilidade.fonteEnunciado).not.toMatch(/parts/);
  });

  it("mantém o 6.17, que usa statement + statement2", async () => {
    const { listarProblemas, construirEnvelopes } = await import("../src/envelopes.js");
    const { casos } = listarProblemas(dom("dominio_01_fracoes_reta_6_17"));
    const c = casos.find((x) => x.caso === "01watermelon");
    const e = construirEnvelopes(c.brdPath, c.manifesto, {
      caso: c.caso,
      camposDaInterface: c.camposDaInterface,
    });
    expect(e.A.problem).toMatch(/melancia/);
    expect(e.usabilidade.fonteEnunciado).toMatch(/^brd:/);
  });

  it("cai no manifesto só quando o .brd realmente não tem enunciado", async () => {
    const { listarProblemas, construirEnvelopes } = await import("../src/envelopes.js");
    const { casos } = listarProblemas(dom("dominio_06_raciocinio_proporcional_7_15"));
    const e = construirEnvelopes(casos[0].brdPath, casos[0].manifesto, {
      caso: casos[0].caso,
      camposDaInterface: casos[0].camposDaInterface,
    });
    expect(e.usabilidade.fonteEnunciado).toBe("package.xml");
    expect(e.A.problem).toBeTruthy();
  });

  it("todo problema dos 9 domínios tem enunciado com número", async () => {
    const { listarProblemas, construirEnvelopes } = await import("../src/envelopes.js");
    const { EXPERIMENT_CONFIG } = await import("../config.js");
    let total = 0;
    const semNumero = [];
    for (const d of Object.values(EXPERIMENT_CONFIG.domains)) {
      for (const c of listarProblemas(d.dir).casos) {
        const u = construirEnvelopes(c.brdPath, c.manifesto, {
          caso: c.caso,
          camposDaInterface: c.camposDaInterface,
        }).usabilidade;
        total++;
        if (!u.enunciadoComNumero) semNumero.push(`${d.id}/${c.caso}`);
      }
    }
    expect(total).toBe(144);
    expect(semNumero).toEqual([]);
  });
});
