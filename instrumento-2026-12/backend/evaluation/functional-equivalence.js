/**
 * evaluation/functional-equivalence.js — Equivalência FUNCIONAL entre dois grafos (Tarefa 7).
 *
 * Métrica SECUNDÁRIA do experimento (ver pré-registro §5). Em vez de comparar a TOPOLOGIA
 * (node-F1, sensível à granularidade), compara o COMPORTAMENTO: dada a MESMA resposta de
 * aluno, os dois tutores reagem igual?
 *
 * Para cada resposta da bateria, cada grafo dá um veredito (player de example-tracing,
 * base em trace-answer.js):
 *   - "erro-previsto" → bate com uma misconception do grafo (devolveria a dica)
 *   - "correto"       → bate com a resposta correta do problema
 *   - "surpresa"      → o grafo não previu (fall-off)
 * Concordância = % de respostas com mesmo veredito nos dois grafos; κ de Cohen corrige o acaso.
 *
 * Robusta à granularidade: não importa em quantos micro-passos cada grafo decompõe — importa
 * se, diante de uma resposta, ambos a tratam da mesma forma. `excludeMechanical` tira os erros
 * mecânicos de interface do especialista (-1, -) da bateria, alinhado ao F1 conceitual.
 */

import { canonAnswer } from "./schema.js";
import { isMechanicalMisconception } from "./parse-ctat-brd.js";

const CATS = ["correto", "erro-previsto", "surpresa"];

// Igualdade semântica de resposta = mesma âncora canônica (reduz frações/decimais:
// 0.25≡1/4, 2/8≡1/4). NÃO usamos o answerMatches do trace-answer.js aqui porque ele
// mal-parseia fração (toNum("1/4")→1), o que faria "1/4" casar com "1/3". canonAnswer
// é a mesma âncora do F1 → veredito coerente com a comparação estrutural.
const sameAnswer = (a, b) => canonAnswer(a) === canonAnswer(b);

/** Veredito de um grafo neutro para uma resposta (misconception tem prioridade, como no tutor). */
export function verdictFor(neutral, answer, correctAnswers = [], opts = {}) {
  const miscs = (neutral.misconceptions || []).filter(
    (m) => !(opts.excludeMechanical && m.mechanical)
  );
  if (miscs.some((m) => sameAnswer(m.wrongAnswer, answer))) return "erro-previsto";
  if ((correctAnswers || []).some((c) => sameAnswer(c, answer))) return "correto";
  return "surpresa";
}

/** Bateria = união (resposta correta) ∪ (wrongAnswers de ambos os grafos), deduplicada por âncora. */
export function buildBattery(expert, robot, correctAnswers = [], opts = {}) {
  const vals = new Map(); // canonAnswer → forma original
  const add = (a) => {
    if (a == null || String(a).trim() === "") return;
    vals.set(canonAnswer(a), String(a));
  };
  for (const c of correctAnswers) add(c);
  for (const m of expert.misconceptions || [])
    if (!(opts.excludeMechanical && m.mechanical)) add(m.wrongAnswer);
  for (const m of robot.misconceptions || []) add(m.wrongAnswer);
  return [...vals.values()];
}

/** κ de Cohen sobre as linhas {expert, robot} em CATS. */
export function cohenKappa(rows) {
  const n = rows.length;
  if (!n) return 1;
  const po = rows.filter((r) => r.expert === r.robot).length / n;
  let pe = 0;
  for (const c of CATS) {
    const pa = rows.filter((r) => r.expert === c).length / n;
    const pb = rows.filter((r) => r.robot === c).length / n;
    pe += pa * pb;
  }
  if (pe >= 1) return po >= 1 ? 1 : 0;
  return (po - pe) / (1 - pe);
}

/**
 * Equivalência funcional entre o grafo do especialista e o do robô.
 * @param {object} expert  grafo neutro do especialista (Envelope B)
 * @param {object} robot   grafo neutro do robô
 * @param {{correctAnswers?:string[], battery?:string[], excludeMechanical?:boolean}} opts
 * @returns {{ n, agreement, kappa, confusion, rows }}
 */
export function functionalEquivalence(expert, robot, opts = {}) {
  const correctAnswers = opts.correctAnswers || [];
  const battery = opts.battery || buildBattery(expert, robot, correctAnswers, opts);
  const rows = battery.map((answer) => ({
    answer,
    expert: verdictFor(expert, answer, correctAnswers, opts),
    robot: verdictFor(robot, answer, correctAnswers, opts),
  }));
  const n = rows.length;
  const agree = rows.filter((r) => r.expert === r.robot).length;
  const agreement = n ? agree / n : 1;

  // matriz de confusão expert(linha) × robot(coluna)
  const confusion = {};
  for (const a of CATS) {
    confusion[a] = {};
    for (const b of CATS)
      confusion[a][b] = rows.filter((r) => r.expert === a && r.robot === b).length;
  }

  return {
    n,
    agreement: round(agreement),
    kappa: round(cohenKappa(rows)),
    stepInclusion: round(traceInclusion(expert, robot)),
    confusion,
    rows,
  };
}

// ── Inclusão de traços STUTTER-INSENSITIVE (handoff 2026-06-30, T7) ───────────
// "O caminho do especialista cabe no robô?" — medir SEM punir granularidade:
// colapsamos os nós no-op (passo sem âncora de resposta, ex.: um "verifica"
// intermediário que o robô insere) e duplicatas consecutivas ANTES de medir a
// inclusão. Senão mede-se granularidade, não comportamento (van Glabbeek:
// inclusão de traços; stutter-equivalence). Projeção: âncora semântica da
// resposta do passo (canonAnswer); fallback = KC quando o passo não tem resposta.

/**
 * O passo é uma ação do ALUNO? O CTAT declara o Actor de cada aresta; quando o
 * campo não vem declarado (é o caso do lado do robô, que só autora ação de
 * aluno), a resposta é sim.
 */
function ehDoAluno(step) {
  const a = String(step?.actor ?? "").trim();
  return a === "" || /^student$/i.test(a);
}

/**
 * Sequência projetada do caminho correto: âncoras de resposta (ou KC), sem
 * no-ops, sem stutter e sem PASSO MECÂNICO.
 *
 * 2026-08-23 — passo mecânico. O projeto já declarava, em dois lugares, que os
 * sentinelas do CTAT ("", "-", "-1") são "sem resposta, nunca resposta":
 * MECHANICAL_SENTINELS em parse-ctat-brd.js (usado para tirar os bugs de
 * interação do F1 conceitual) e SENTINELAS em validacao_ctat_2026/src/envelopes.js
 * (usado para decidir o que o robô pode ver). Só o Q3a discordava: ele contava o
 * "-1" do clique no botão Done como um ESTADO do caminho do especialista.
 *
 * O custo dessa incoerência foi medido: o "-1" é o último elemento em 19/19 casos
 * do 8.12 e 24/24 do 6.17, e o robô nunca o produz — casamento 0 em 311 corridas.
 * Isso é 1/13 do denominador no 8.12 (7,7 pontos por caso) e 1/5,9 no 6.17
 * (16,9 pontos). Um ponto perdido de graça em 100% dos casos, por convenção de
 * notação e não por diferença de autoria.
 *
 * A regra é aplicada aos DOIS lados pela mesma função, então nada aqui favorece
 * o robô: se ele emitir um sentinela, ele também não conta.
 */
export function projectedPath(neutral) {
  const seq = [];
  for (const { ancora } of passosComparaveis(neutral)) {
    if (seq[seq.length - 1] === ancora) continue; // stutter (repetição consecutiva) → colapsa
    seq.push(ancora);
  }
  return seq;
}

/**
 * Os passos que contam como estado do ALUNO, UM POR OCORRÊNCIA: os mesmos três
 * filtros de sempre (passo mecânico, ação do tutor, no-op), sem colapsar
 * repetição. Devolve também o índice de cada um em `steps`.
 *
 * 2026-12-12 (Emenda 6): `projectedPath` colapsa repetições CONSECUTIVAS, e o
 * que é consecutivo depende da ordem em que os passos foram demonstrados. No
 * 8.12 o especialista digita "50" em quatro campos seguidos e sobram 12 âncoras
 * de 24 passos; percorrido em outra ordem que o tutor aceita, o MESMO caminho
 * daria outra contagem. Uma leitura que não dependa da ordem da demonstração
 * precisa contar o passo, não a sequência de valores distintos.
 */
export function passosComparaveis(neutral) {
  const out = [];
  (neutral.steps || []).forEach((s, indice) => {
    const bruto = s.answer ?? "";
    // passo mecânico de interface (clique no Done, campo em branco) → não é estado
    if (String(bruto).trim() !== "" && isMechanicalMisconception(bruto)) return;
    // ação do TUTOR, não do aluno → não é estado que o robô deveria reproduzir
    if (!ehDoAluno(s)) return;
    const ancora = canonAnswer(bruto) || (s.kc ? "kc:" + String(s.kc) : "");
    if (!ancora) return; // no-op (sem resposta nem KC) → colapsa
    out.push({ indice, ancora });
  });
  return out;
}

/**
 * Fração da sequência do ESPECIALISTA coberta como SUBSEQUÊNCIA (ordem preservada,
 * lacunas permitidas) da sequência do robô — direcional: "o essencial do especialista
 * cabe no robô", extras do robô não punem. 1 = caminho inteiro contido.
 */
export function traceInclusion(expert, robot) {
  const E = projectedPath(expert);
  const R = projectedPath(robot);
  if (!E.length) return 1;
  // LCS clássico O(|E|·|R|) — sequências curtas (passos de um exercício).
  const dp = Array.from({ length: E.length + 1 }, () => new Array(R.length + 1).fill(0));
  for (let i = 1; i <= E.length; i++)
    for (let j = 1; j <= R.length; j++)
      dp[i][j] =
        E[i - 1] === R[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[E.length][R.length] / E.length;
}

function round(x) {
  return Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x;
}
