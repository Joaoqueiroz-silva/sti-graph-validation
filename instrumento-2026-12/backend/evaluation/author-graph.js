/**
 * evaluation/author-graph.js — O robô AUTORA o grafo para uma interface DADA.
 *
 * É o "desacoplamento" que o experimento exige: hoje o pipeline gera interface +
 * grafo juntos; aqui ele ACEITA uma interface externa (fixa) e autora SÓ o grafo.
 *
 * Fluxo (idêntico em espírito ao pipeline real):
 *   interface + traces dos 3 alunos-simulados → config → graphForge (determinístico)
 *
 * `traces` é o que os 3 agentes-aluno produzem ao "resolver" a interface:
 *   {
 *     correctPath:    [{ kc, action, result }],                // aluno avançado
 *     misconceptions: [{ step, id, type, wrongAnswer, buggyRule?, description, feedback, severity }], // em-risco
 *     hints:          [{ step, text }]                          // mediano (hesitações)
 *   }
 *
 * Para o caminho com LLM de verdade, gere `traces` com os agentes-aluno e passe
 * aqui (veja simulateStudentsLLM no README). graphForge é puro e síncrono.
 */

import { graphForge } from "../agents/graphforge.js";
import { ancorarMisconceptions } from "../agents/diagnostics/misconception-anchoring.js";

/** interface + traces → config do graphForge. */
export function buildGraphForgeConfig(iface, traces, opts = {}) {
  const profile = iface.profile || "reader";
  const difficulty = iface.difficulty || "medium";
  const kcs = (iface.knowledgeComponents || []).map((kc) => ({
    id: kc.id,
    name: kc.name || kc.id,
    difficulty: kc.difficulty || "medium",
    prerequisites: kc.prerequisites || [],
    masteryThreshold: 0.85,
  }));

  const steps = (traces.correctPath || []).map((s, i) => ({
    index: i + 1,
    kc: s.kc || kcs[Math.min(i, kcs.length - 1)]?.id || "kc_default",
    action: s.action || "",
    result: s.result || "",
  }));

  // 2026-07-19 (Trilha A — sem teto, filosofia do 3b): NENHUM slice/limite aqui,
  // de propósito — o robô produz quantos erros por passo forem necessários
  // (princípio CTAT) e TODOS entram no grafo. Qualquer teto voltaria a mascarar
  // a completude que o experimento mede.
  //
  // 2026-08-22 (F1): a ancoragem continua por ÍNDICE, e isso é resultado medido,
  // não inércia. O A/B sobre os mesmos traces mostrou que reconciliar por KC
  // PIORA o posicionamento (25,0% → 11,1%), porque o KC quase nunca identifica um
  // passo só: em 248 de 356 casos o mesmo KC cobria vários passos e quem decidia
  // era o desempate. O que entrou de novo foi a REJEIÇÃO de erro cujo valor é a
  // resposta certa do passo, que sozinha rendeu +2,8 pontos de posicionamento.
  // `opts.ancoragem: "conteudo"` fica disponível para reanálise.
  const { porPasso, diagnostico } = ancorarMisconceptions(steps, traces.misconceptions || [], {
    modo: opts.ancoragem === "conteudo" ? "conteudo" : "indice",
  });
  const misconceptions = {}; // { [stepIndex0based]: [...] }
  for (const [idx, lista] of Object.entries(porPasso)) {
    misconceptions[idx] = lista.map((m) => ({
      id: m.id,
      type: m.type || "conceptual_error",
      wrongAnswer: m.wrongAnswer ?? "",
      // 2026-07-19: buggyRule (receita mecânica, estilo 3b de produção) enriquece
      // a description quando ela faltar — é material do próprio robô, não sintético.
      description: m.description || m.buggyRule || "",
      buggyRule: m.buggyRule || "",
      feedback: m.feedback || m.howToFix || "",
      severity: m.severity || "moderate",
    }));
  }

  const hints = {}; // { [stepIndex0based]: [...] }
  for (const h of traces.hints || []) {
    const idx = Math.max(0, (h.step || 1) - 1);
    (hints[idx] ||= []).push(typeof h === "string" ? h : h.text || "");
  }

  return { steps, misconceptions, hints, kcs, profile, difficulty, _ancoragem: diagnostico };
}

/** Autora o behaviorGraph (formato EducaOFF) para a interface dada. */
export function authorGraphForInterface(iface, traces, opts = {}) {
  return authorGraphWithDiagnostics(iface, traces, opts).graph;
}

/**
 * Igual à anterior, mas devolve também o DIAGNÓSTICO da compilação.
 *
 * 2026-08-21 (auditoria, bloco 3): o graphForge descarta silenciosamente toda
 * misconception sem `wrongAnswer` concreto, com id genérico reservado, ou com
 * template não resolvido ({A}, {B}). Isso é correto em produção (esses erros são
 * instanciados depois, pelo Agent 6), mas no experimento vira "miss" no recall
 * SEM que ninguém saiba que foi descarte de formato, não incapacidade pedagógica.
 * O prompt do 3b, aliás, MANDA usar variáveis genéricas — a instrução concreta
 * viaja por `seedProblems` e a obediência é estocástica. Sem medir o descarte,
 * uma parte da "cobertura baixa" é artefato de regime de prompt.
 */
export function authorGraphWithDiagnostics(iface, traces, opts = {}) {
  const config = buildGraphForgeConfig(iface, traces, opts);
  const propostas = Object.values(config.misconceptions).flat();
  const { graph } = graphForge(config);
  injectStepAnswers(graph, config);
  injectStepHints(graph, config);

  const compiladas = new Set();
  for (const n of graph.nodes || []) for (const m of n.misconceptions || []) compiladas.add(m.id);
  const descartadas = propostas.filter((m) => !compiladas.has(m.id));
  return {
    graph,
    diagnostics: {
      misconceptionsPropostas: propostas.length,
      misconceptionsCompiladas: compiladas.size,
      descartadasPeloFiltro: descartadas.length,
      motivos: descartadas.map((m) => ({
        id: m.id,
        semWrongAnswer: !String(m.wrongAnswer ?? "").trim(),
        comTemplate: /\{[^}]*\}|\$\{/.test(String(m.wrongAnswer ?? "") + String(m.id ?? "")),
      })),
      dicasPropostas: Object.values(config.hints).flat().length,
      ancoragem: config._ancoragem,
    },
  };
}

/**
 * 2026-08-21 (auditoria D3, SÓ avaliação): o graphForge deixa `node.hints = []` e
 * manda as dicas para o slot manifest, porque em PRODUÇÃO quem as materializa é o
 * Agent 6. Na avaliação não existe essa fase, então as dicas que o agente 3c
 * produziu nunca chegavam ao grafo e Q3c comparava dois conjuntos vazios. Mesma
 * situação e mesma solução de `injectStepAnswers`. NÃO altera o graphForge real.
 */
function injectStepHints(graph, config) {
  const byId = new Map((graph.nodes || []).map((n) => [n.id, n]));
  (config.hints ? Object.entries(config.hints) : []).forEach(([idx, arr]) => {
    const node = byId.get("step_" + (Number(idx) + 1));
    if (!node || node.type !== "step" || !Array.isArray(arr)) return;
    if (Array.isArray(node.hints) && node.hints.length > 0) return;
    node.hints = arr
      .map((h, i) => ({ level: i + 1, text: typeof h === "string" ? h : h?.text || "" }))
      .filter((h) => h.text.trim() !== "");
  });
}

/**
 * 2026-06-26 (A1, SÓ avaliação): o graphForge grava `expectedInput.value = null`
 * (graphforge.js:344) porque em PRODUÇÃO esse campo é preenchido depois, no lock
 * pós-UI (gotcha #1 do CLAUDE.md). Na avaliação não há esse lock, então a resposta
 * concreta que o aluno-simulado produziu (`config.steps[i].result`, preservada acima)
 * nunca chegava ao nó — e `schema.js` chaveava o passo por KC, não pela resposta,
 * zerando o recall de passos por construção. Aqui injetamos o `result` no nó `step_{i+1}`
 * correspondente. NÃO altera o graphForge de produção (a mutação é local ao grafo de eval).
 */
function injectStepAnswers(graph, config) {
  const byId = new Map((graph.nodes || []).map((n) => [n.id, n]));
  (config.steps || []).forEach((step, i) => {
    const node = byId.get("step_" + (i + 1));
    if (!node || node.type !== "step" || !node.expectedInput) return;
    const r = step.result;
    if (
      (node.expectedInput.value == null || node.expectedInput.value === "") &&
      r != null &&
      String(r).trim() !== ""
    ) {
      node.expectedInput.value = String(r);
    }
  });
}
