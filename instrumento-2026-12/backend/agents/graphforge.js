import { getPrerequisites, getRelationships, getMisconceptions } from "./ontology-client.js";
import { logger } from "../lib/logger.js";
import { inferRequestedStepMinimum } from "./patterns/quality-gate.js";
import {
  hasUnresolvedGraphTemplate,
  isOperationalMisconceptionId,
} from "./behavior-graph-semantics.js";

/**
 * GraphForge V7 — Algoritmo Deterministico de Grafos Comportamentais
 *
 * Cria grafos COMPLETOS com garantias estruturais por construcao:
 * - Toda edge from/to aponta para node existente
 * - Caminho start->goal sempre existe (BFS verificado)
 * - Todo step tem edge "correct" saindo
 * - Todo scaffold tem edge "correct" retornando ao step pai
 * - Zero IDs duplicados
 *
 * LLMs preenchem CONTEUDO (slots) — NUNCA estrutura.
 */

// ============================================================
// TOPOLOGY CONFIG por perfil/dificuldade
// ============================================================
const TOPOLOGY = {
  pre_literate: {
    minSteps: 1,
    defaultSteps: 2,
    maxSteps: 3,
    skipEdges: false,
    genericScaffold: true,
    defaultMaxAttempts: 2,
    defaultTimeThreshold: null,
  },
  early_reader: {
    minSteps: 2,
    defaultSteps: 3,
    maxSteps: 5,
    skipEdges: false,
    genericScaffold: true,
    defaultMaxAttempts: 2,
    defaultTimeThreshold: 60,
  },
  reader: {
    minSteps: 2,
    defaultSteps: 4,
    maxSteps: 7,
    skipEdges: true,
    genericScaffold: false,
    defaultMaxAttempts: 3,
    defaultTimeThreshold: 90,
  },
  advanced: {
    minSteps: 3,
    defaultSteps: 5,
    maxSteps: 10,
    skipEdges: true,
    genericScaffold: false,
    defaultMaxAttempts: 3,
    defaultTimeThreshold: 120,
  },
};

/**
 * Resolve o limite estrutural do GraphForge. A descrição do professor é uma
 * restrição de geração, não apenas texto para o LLM: quando ele pede cinco
 * passos, o backbone não pode continuar aplicando o default de quatro do
 * perfil reader/medium e descartar o quinto passo já produzido pelos agentes.
 */
/**
 * Limite de segurança absoluto. Não é decisão pedagógica, é anti-degenerado:
 * existe para que texto livre do professor ou trace degenerado do LLM não
 * materialize uma sequência infinita.
 *
 * 2026-08-23: era 20, e 20 CORTAVA PELA METADE um grafo de especialista real. O
 * maior pacote do corpus CTAT/MathTutor (7.15, raciocínio proporcional) tem 55
 * campos de tela e 72 arestas corretas, que projetam em 48 estados. Com o teto
 * em 20, o robô estava proibido por construção de empatar com o humano nos
 * pacotes grandes — e o experimento mediu isso como se fosse incapacidade do
 * agente. 60 cobre o corpus inteiro com folga e continua sendo backstop.
 *
 * Configurável por ambiente para que afrouxar não exija mudar código.
 */
export const TETO_ABSOLUTO_DE_PASSOS = Math.max(1, Number(process.env.STI_TETO_PASSOS) || 60);

export function resolveGraphForgeStepPlan({
  availableSteps = 0,
  profile = "reader",
  difficulty = "medium",
  description = "",
  numProblems = 1,
  camposDaTela = 0,
} = {}) {
  const topo = TOPOLOGY[profile] || TOPOLOGY.reader;
  let dynamicMax;
  if (difficulty === "easy") dynamicMax = topo.minSteps + 1;
  else if (difficulty === "hard") dynamicMax = topo.maxSteps;
  else dynamicMax = topo.defaultSteps;

  const requested = inferRequestedStepMinimum(description);
  // 2026-08-23: o pedido do professor era truncado em 12 "porque a rota aceita
  // até 12 problemas" — dois números sem relação. Quem pede 30 passos para uma
  // titulação de química estava sendo silenciosamente atendido com 12. O
  // backstop contra texto livre absurdo é o TETO_ABSOLUTO_DE_PASSOS, aplicado
  // uma vez no fim; não precisa de um segundo teto aqui, menor e escondido.
  const requestedMinimum = Math.min(Number(requested.minimum) || 0, TETO_ABSOLUTO_DE_PASSOS);
  const problemCount = Math.max(1, Number(numProblems) || 1);
  const requestedPerProblemMinimum =
    requestedMinimum > 0
      ? requested.perProblem
        ? requestedMinimum
        : Math.ceil(requestedMinimum / problemCount)
      : 0;
  if (requestedPerProblemMinimum > 0) dynamicMax = Math.max(dynamicMax, requestedPerProblemMinimum);

  // 2026-08-02 (merge #27-#33 + auditoria): o minimo pedido pelo professor agora
  // e PISO, nao so teto. Antes `min(availableSteps, dynamicMax)` deixava o pedido
  // de 5 passos virar 4 sempre que o planejador rendia menos candidatos, e o
  // quality gate rejeitava a geracao inteira ("4/5 passos minimos solicitados").
  // So e seguro elevar porque o merge trouxe completeDeterministicStepPlan, que
  // materializa os passos faltantes a partir das KCs em vez de deixar buraco.
  //
  // 2026-08-22 (F2, "truncamento silencioso"): o teto do perfil DEIXA DE CORTAR.
  // Medido na validação contra o CTAT: no perfil padrão reader/medium ele levava
  // 13 passos disponíveis para 4, e as misconceptions e dicas presas aos passos
  // cortados sumiam sem aviso — que é exatamente a fragilidade F2 do documento de
  // metodologia. O teto continua CALCULADO e REPORTADO (`dynamicMax`,
  // `acimaDoPerfil`), porque saber que a atividade ficou mais longa do que o
  // perfil sugere é informação útil para o quality gate; ele só não decide mais
  // sozinho jogar material fora. Sobra um limite de segurança absoluto para que
  // texto livre ou trace degenerado não materialize sequência gigante.
  //
  // 2026-08-22 (interface-first): quando a tela foi decidida antes, cada campo em
  // que o aluno age É um passo — essa é a semântica do CTAT, onde a `Selection`
  // de cada aresta é o id de um campo da interface. O número de campos vira PISO,
  // pelo mesmo motivo do pedido do professor: sem isso o passo que corresponde ao
  // campo de escolha some, e com ele o erro de interação que os agentes-aluno
  // previram olhando justamente para aquele campo.
  const pisoDaTela = Math.min(Math.max(Number(camposDaTela) || 0, 0), TETO_ABSOLUTO_DE_PASSOS);
  const disponivel = Math.max(topo.minSteps, Number(availableSteps) || 0);
  const piso = Math.max(requestedPerProblemMinimum, pisoDaTela);
  const stepCount = Math.min(Math.max(disponivel, piso), TETO_ABSOLUTO_DE_PASSOS);

  return {
    stepCount,
    dynamicMax,
    requestedMinimum,
    requestedPerProblemMinimum,
    requestedPerProblem: requested.perProblem === true,
    camposDaTela: pisoDaTela,
    completadoPorPedido: stepCount > disponivel,
    completadoPelaTela:
      pisoDaTela > 0 && pisoDaTela > disponivel && pisoDaTela >= requestedPerProblemMinimum,
    // O perfil sugeria menos do que o material rendeu. Não corta, mas avisa.
    acimaDoPerfil: stepCount > dynamicMax,
    tetoAbsoluto: TETO_ABSOLUTO_DE_PASSOS,
  };
}

function hasProblemId(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function filterSolutionsForRepresentative(solutions, representativeProblemId) {
  const source = Array.isArray(solutions) ? solutions : [];
  if (!hasProblemId(representativeProblemId)) return source;

  // Traces legadas não tinham problemId. Nelas mantemos o comportamento
  // anterior; quando a coleção é identificada, porém, não misturamos evidência
  // de outro problema no backbone escolhido como representante.
  if (!source.some((solution) => hasProblemId(solution?.problemId))) return source;
  const targetId = String(representativeProblemId).trim();
  return source.filter(
    (solution) =>
      hasProblemId(solution?.problemId) && String(solution.problemId).trim() === targetId
  );
}

function completeDeterministicStepPlan(sourceSteps, kcs, targetCount) {
  const origem = Array.isArray(sourceSteps) ? sourceSteps : [];
  // 2026-08-22 (F2): se ainda houver corte — só acima do teto absoluto — os
  // índices descartados voltam ao chamador, para que as misconceptions e dicas
  // presas neles sejam reancoradas em vez de sumirem.
  const descartados =
    origem.length > targetCount ? origem.slice(targetCount).map((_, i) => targetCount + i) : [];
  const planned = origem.slice(0, targetCount).map((step) => ({ ...step }));
  const kcPlan = Array.isArray(kcs) ? kcs.filter((kc) => kc?.id) : [];

  while (planned.length < targetCount) {
    const usedKcs = new Set(planned.map((step) => step.kc).filter(Boolean));
    const nextIndex = planned.length;
    const nextKc =
      kcPlan.find((kc) => !usedKcs.has(kc.id)) ||
      kcPlan[nextIndex % Math.max(kcPlan.length, 1)] ||
      null;
    const kcId = nextKc?.id || planned[planned.length - 1]?.kc || "kc_default";
    const kcLabel = nextKc?.name || String(kcId).replace(/^kc_/, "").replace(/_/g, " ");

    planned.push({
      index: nextIndex + 1,
      kc: kcId,
      action: `Aplicar ${kcLabel || "o conhecimento-alvo"}`,
      result: "",
      synthesizedByGraphForge: true,
    });
  }

  planned.indicesDescartados = descartados;
  return planned;
}

// ============================================================
// EXTRACT CONFIG from pipeline state
// ============================================================
export async function extractGraphForgeConfig(state) {
  const profile = state.interfaceSpec?.profile || "reader";
  const difficulty = state.difficulty || "medium";
  const kcs = (state.knowledgeComponents || []).map((kc) => ({
    id: kc.id,
    name: kc.name,
    difficulty: kc.difficulty || "medium",
    prerequisites: kc.prerequisites || [],
    masteryThreshold: 0.85,
  }));

  // Extract a representative per-problem path from advancedTrace. The graph is
  // cloned/compiled PER exercise later, so concatenating traces from different
  // seed problems would turn local step=1 sequences into one artificial path.
  const advSolutions = state.advancedTrace?.solutions || [];
  const steps = [];

  const candidateTraces = advSolutions
    .map((solution, solutionIndex) => ({
      solutionIndex,
      problemId: solution.problemId,
      trace: (solution.solutionTrace || []).filter((item) => item.isCorrect !== false),
    }))
    .filter((candidate) => candidate.trace.length > 0)
    .sort(
      (a, b) =>
        b.trace.length - a.trace.length ||
        new Set(b.trace.map((item) => item.kcUsed).filter(Boolean)).size -
          new Set(a.trace.map((item) => item.kcUsed).filter(Boolean)).size ||
        a.solutionIndex - b.solutionIndex
    );
  const representative = candidateTraces[0] || null;
  const representativeTrace = representative?.trace || [];
  const representativeProblemId = representative?.problemId;
  for (const item of representativeTrace) {
    steps.push({
      index: item.step || steps.length + 1,
      kc: item.kcUsed || kcs[0]?.id || "kc_default",
      action: item.action || "",
      result: item.result || "",
    });
  }

  // Extract misconceptions from atRiskTrace
  const riskSolutions = filterSolutionsForRepresentative(
    state.atRiskTrace?.solutions,
    representativeProblemId
  );
  const misconceptionsByStep = {};

  for (const sol of riskSolutions) {
    for (const attempt of sol.attempts || []) {
      for (const t of attempt.solutionTrace || []) {
        if (t.isCorrect === false && t.error) {
          const stepIdx = (t.step || 1) - 1;
          if (!misconceptionsByStep[stepIdx]) misconceptionsByStep[stepIdx] = [];
          const existing = misconceptionsByStep[stepIdx].find(
            (m) => m.id === t.error.misconceptionId
          );
          if (!existing && t.error.misconceptionId) {
            misconceptionsByStep[stepIdx].push({
              id: t.error.misconceptionId,
              type: t.error.type || "conceptual_error",
              wrongAnswer: t.error.wrongAnswer ?? t.result ?? "",
              description: t.error.description || "",
              feedback: t.error.howToFix || t.error.feedback || "",
              severity: t.error.severity || "moderate",
            });
          }
        }
      }
    }
  }

  // Extract hints from averageTrace (hesitation points)
  const avgSolutions = filterSolutionsForRepresentative(
    state.averageTrace?.solutions,
    representativeProblemId
  );
  const hintsByStep = {};

  for (const sol of avgSolutions) {
    for (const t of sol.solutionTrace || []) {
      const stepIdx = (t.step || 1) - 1;
      if (t.hesitation || (t.hintsNeeded && t.hintsNeeded.length > 0)) {
        if (!hintsByStep[stepIdx]) hintsByStep[stepIdx] = [];
        for (const h of t.hintsNeeded || []) {
          hintsByStep[stepIdx].push(typeof h === "string" ? h : h.message || h.hint || "");
        }
      }
    }
  }

  // Dynamic step limit: adapts to difficulty and what Agent 3a generated
  const topo = TOPOLOGY[profile] || TOPOLOGY.reader;

  // 2026-08-02 (merge): o plano vem do resolvedor que honra o minimo do professor
  // (HEAD) e a materializacao usa completeDeterministicStepPlan (#27-#33), que
  // completa a partir das KCs quando o Agent 3a rendeu menos passos que o pedido.
  const stepPlan = resolveGraphForgeStepPlan({
    availableSteps: steps.length,
    profile,
    difficulty,
    description: state.description || "",
    numProblems: state.numProblems || 1,
    camposDaTela: state.interfaceBlueprint?.campos?.length || 0,
  });
  const stepCount = stepPlan.stepCount;
  const limitedSteps = completeDeterministicStepPlan(steps, kcs, stepCount);

  logger.info(
    {
      module: "graphforge",
      phase: "steps",
      generated: steps.length,
      profile,
      minSteps: topo.minSteps,
      maxSteps: topo.maxSteps,
      difficulty,
      used: limitedSteps.length,
      requestedMinSteps: stepPlan.requestedMinimum,
      requestedMinStepsInGraph: stepPlan.requestedPerProblemMinimum,
      requestedMinStepsPerProblem: stepPlan.requestedPerProblem,
      dynamicMax: stepPlan.dynamicMax,
      acimaDoPerfil: stepPlan.acimaDoPerfil,
      descartados: (limitedSteps.indicesDescartados || []).length,
    },
    "Steps configuration"
  );

  // 2026-08-22 (F2): se algum passo foi cortado pelo teto absoluto, o conteúdo
  // preso a ele é REANCORADO no último passo sobrevivente. Antes desaparecia em
  // silêncio, junto com as misconceptions e as dicas — que é o defeito que a
  // fragilidade F2 nomeia. Reancorar é pior que manter o passo, mas é muito
  // melhor que perder o diagnóstico sem ninguém saber.
  const descartados = limitedSteps.indicesDescartados || [];
  if (descartados.length) {
    const ultimo = limitedSteps.length - 1;
    let miscsMovidas = 0;
    let dicasMovidas = 0;
    for (const idx of descartados) {
      for (const m of misconceptionsByStep[idx] || []) {
        (misconceptionsByStep[ultimo] ||= []).push(m);
        miscsMovidas++;
      }
      delete misconceptionsByStep[idx];
      for (const h of hintsByStep[idx] || []) {
        (hintsByStep[ultimo] ||= []).push(h);
        dicasMovidas++;
      }
      delete hintsByStep[idx];
    }
    logger.warn(
      {
        module: "graphforge",
        phase: "steps-descartados",
        passos: descartados.length,
        miscsMovidas,
        dicasMovidas,
      },
      "Passos acima do teto absoluto descartados; conteúdo reancorado no último passo"
    );
  }

  // Build per-step arrays
  const miscArr = limitedSteps.map((_, i) => misconceptionsByStep[i] || []);
  const hintArr = limitedSteps.map((_, i) => hintsByStep[i] || []);

  // Extract masterGraphContext data for richer graph building
  const masterCtx = state.masterGraphContext || {};
  const masterKCs = masterCtx.relatedKCs || [];

  // Enrich KC mastery thresholds from Master Graph
  for (const kc of kcs) {
    const masterKc = masterKCs.find((mk) => mk.id === kc.id);
    if (masterKc) {
      kc.masteryThreshold = masterKc.mastery_threshold || kc.masteryThreshold || 0.85;
      // Merge known prerequisites from Master Graph
      if (masterKc.prerequisites?.length && !kc.prerequisites?.length) {
        kc.prerequisites = masterKc.prerequisites;
      }
    }
  }

  // V9.2: Enrich with ontology prerequisites and relationships (non-blocking)
  try {
    const withTimeout = (promise, ms) =>
      Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
      ]);
    const ontEnrichPromises = kcs.map(async (kc) => {
      const [prereqs, rels, miscs] = await Promise.all([
        withTimeout(getPrerequisites(kc.id), 2000).catch(() => []),
        withTimeout(getRelationships(kc.id), 2000).catch(() => []),
        withTimeout(getMisconceptions(kc.id), 2000).catch(() => []),
      ]);
      if (prereqs.length > 0 && (!kc.prerequisites || kc.prerequisites.length === 0)) {
        kc.prerequisites = prereqs.map((p) => p.prereqId);
        logger.debug(
          { module: "graphforge", phase: "ontology-enrich", kcId: kc.id, prereqs: prereqs.length },
          "Ontology enriched"
        );
      }
      if (rels.length > 0) {
        kc.ontologyRelationships = rels;
      }
      if (miscs.length > 0) {
        kc.ontologyMisconceptions = miscs;
      }
    });
    await Promise.all(ontEnrichPromises);
    logger.info(
      { module: "graphforge", phase: "ontology-enrich-done", kcCount: kcs.length },
      "Ontology enrichment complete"
    );
  } catch (e) {
    logger.warn(
      { module: "graphforge", phase: "ontology-enrich", err: e.message },
      "Ontology enrichment falhou (non-fatal)"
    );
  }

  // Extract known misconceptions from Master Graph for steps that lack them
  const masterMisconceptions = {};
  if (masterCtx.relatedGraphs?.length) {
    for (const mg of masterCtx.relatedGraphs) {
      for (const node of mg.nodes || []) {
        if (node.misconceptions?.length) {
          for (const misc of node.misconceptions) {
            if (misc.id && !masterMisconceptions[misc.id]) {
              masterMisconceptions[misc.id] = misc;
            }
          }
        }
      }
    }
  }

  // Enrich steps that have no misconceptions with Master Graph misconceptions
  for (let i = 0; i < limitedSteps.length; i++) {
    if (miscArr[i].length === 0) {
      // Try to find misconceptions from Master Graph for this KC
      const stepKc = limitedSteps[i].kc;
      const masterMiscs = Object.values(masterMisconceptions).filter(
        (m) => m.kcId === stepKc || m.prerequisiteGap === stepKc
      );
      if (masterMiscs.length > 0) {
        miscArr[i] = masterMiscs.slice(0, 2).map((m) => ({
          id: m.id,
          type: m.misconceptionType || m.type || "conceptual_error",
          wrongAnswer: m.wrongAnswer || "",
          description: m.description || "",
          feedback: m.feedback || "",
          severity: m.severity || "moderate",
        }));
        logger.debug(
          {
            module: "graphforge",
            phase: "step-misc-enrich",
            stepIndex: i + 1,
            misconceptions: miscArr[i].length,
          },
          "Step enriched com misconceptions"
        );
      }
    }
  }

  return { steps: limitedSteps, misconceptions: miscArr, hints: hintArr, kcs, profile, difficulty };
}

// ============================================================
// GRAPHFORGE — Main algorithm
// ============================================================
export function graphForge(config) {
  const {
    steps = [],
    misconceptions = [],
    hints = [],
    kcs = [],
    profile = "reader",
    difficulty = "medium",
  } = config || {};
  const topo = TOPOLOGY[profile] || TOPOLOGY.reader;

  const nodeRegistry = new Map();
  const edges = [];

  // Helper: create and register a node
  function createNode(id, type, extra = {}) {
    if (nodeRegistry.has(id)) {
      logger.warn(
        { module: "graphforge", phase: "duplicate-node", nodeId: id },
        "Duplicate node ID — skipping"
      );
      return nodeRegistry.get(id);
    }
    const node = { id, type, description: "", instruction: null, ...extra };
    nodeRegistry.set(id, node);
    return node;
  }

  // Helper: add edge (guaranteed valid)
  function addEdge(from, to, condition, priority) {
    if (!nodeRegistry.has(from) || !nodeRegistry.has(to)) {
      logger.warn(
        { module: "graphforge", phase: "skip-edge", from, to },
        "Skipping edge — missing node"
      );
      return;
    }
    // Avoid duplicate edges
    const dup = edges.find((e) => e.from === from && e.to === to && e.condition === condition);
    if (dup) return;
    edges.push({ from, to, condition, priority: priority || 0 });
  }

  // ======================================
  // PHASE A: Create all nodes
  // ======================================

  // A1. Start and Goal
  createNode("start", "start", { description: "Inicio do exercicio" });
  createNode("goal", "goal", { description: "Exercicio completo" });

  // A2. Step nodes
  const stepNodes = [];
  const effectiveSteps =
    steps.length > 0
      ? steps
      : [{ index: 1, kc: kcs[0]?.id || "kc_default", action: "Resolver", result: "" }];

  // Somente erros detectáveis podem virar branches executáveis. Traces genéricas
  // frequentemente contêm {A}/{B}; esses slots não devem chegar ao aluno como
  // matchers. As options concretas dos agentes finais serão compiladas depois.
  const operationalMisconceptions = effectiveSteps.map((_, stepIndex) => {
    const seen = new Set();
    return (Array.isArray(misconceptions[stepIndex]) ? misconceptions[stepIndex] : []).filter(
      (misc) => {
        const id = String(misc?.id || "").trim();
        const wrongAnswer = String(misc?.wrongAnswer ?? "").trim();
        if (
          !id ||
          !isOperationalMisconceptionId(id) ||
          !wrongAnswer ||
          hasUnresolvedGraphTemplate(id) ||
          hasUnresolvedGraphTemplate(wrongAnswer) ||
          seen.has(id)
        ) {
          return false;
        }
        seen.add(id);
        return true;
      }
    );
  });
  const misconceptionUsage = new Map();
  for (const stepMiscs of operationalMisconceptions) {
    for (const misc of stepMiscs) {
      misconceptionUsage.set(misc.id, (misconceptionUsage.get(misc.id) || 0) + 1);
    }
  }
  const reservedGenericScaffoldIds = new Set(
    operationalMisconceptions
      .map((stepMiscs, stepIndex) =>
        topo.genericScaffold && stepMiscs.length === 0 ? `scaffold_generic_s${stepIndex + 1}` : null
      )
      .filter(Boolean)
  );
  const scaffoldIdFor = (stepIndex, misconceptionId) => {
    const safeMisc = String(misconceptionId).replace(/[^A-Za-z0-9_.:-]+/g, "_");
    let scaffoldId =
      (misconceptionUsage.get(misconceptionId) || 0) > 1
        ? `scaffold_${safeMisc}__step_${stepIndex + 1}`
        : `scaffold_${safeMisc}`;
    if (reservedGenericScaffoldIds.has(scaffoldId)) {
      scaffoldId = `${scaffoldId}__misc_step_${stepIndex + 1}`;
    }
    return scaffoldId;
  };

  for (let i = 0; i < effectiveSteps.length; i++) {
    const step = effectiveSteps[i];
    const kcId = step.kc || kcs[Math.min(i, kcs.length - 1)]?.id || "kc_default";

    const node = createNode("step_" + (i + 1), "step", {
      description: step.action || "Passo " + (i + 1),
      instruction: null,
      expectedInput: {
        value: null,
        validator: "exact",
        acceptableVariations: [],
        renderAs: null,
        visualConfig: null,
      },
      knowledgeComponents: [kcId],
      cognitiveLoad: estimateCognitiveLoad(i, effectiveSteps.length, difficulty),
      hints: [],
      misconceptions: [],
      scaffoldTrigger: {
        maxAttempts: topo.defaultMaxAttempts,
        timeThresholdSeconds: topo.defaultTimeThreshold,
        prerequisiteMasteryBelow: null,
      },
      scaffoldNodes: [],
      craStage: getCraStage(profile),
      illustration: null,
      audioNarration: null,
      guideMessage: null,
      soundEffect: null,
    });
    stepNodes.push(node);
  }

  // A3. Scaffold nodes (from atRiskTrace misconceptions)
  for (let si = 0; si < stepNodes.length; si++) {
    const stepMiscs = operationalMisconceptions[si] || [];

    for (let mi = 0; mi < stepMiscs.length; mi++) {
      const misc = stepMiscs[mi];
      const miscId = misc.id || "misc_s" + (si + 1) + "_" + (mi + 1);
      const scaffoldId = scaffoldIdFor(si, miscId);

      createNode(scaffoldId, "scaffold", {
        description: "Remediacao: " + (misc.description || miscId),
        targetMisconception: miscId,
        instruction: misc.feedback || misc.description || null,
        expectedInput: null,
        knowledgeComponents: stepNodes[si].knowledgeComponents.slice(),
        subSteps: [],
      });

      // Add misconception data to step node
      stepNodes[si].misconceptions.push({
        id: miscId,
        wrongAnswer: String(misc.wrongAnswer ?? ""),
        misconceptionType: misc.type || "conceptual_error",
        description: misc.description || "",
        feedback: misc.feedback || "Tente novamente com cuidado.",
        severity: misc.severity || "moderate",
        matcher: "exact",
      });

      stepNodes[si].scaffoldNodes.push(scaffoldId);
    }

    // A3b. Generic "struggles" scaffold if configured and no specific misconceptions
    const needsGeneric = topo.genericScaffold && stepMiscs.length === 0;
    if (needsGeneric) {
      const genericId = "scaffold_generic_s" + (si + 1);
      createNode(genericId, "scaffold", {
        description: "Scaffold generico para passo " + (si + 1),
        targetMisconception: "generic_struggle",
        instruction: null,
        expectedInput: null,
        knowledgeComponents: stepNodes[si].knowledgeComponents.slice(),
        subSteps: [],
      });
      stepNodes[si].scaffoldNodes.push(genericId);
    }
  }

  // ======================================
  // PHASE B: Create all edges (GUARANTEED VALID)
  // ======================================

  // B1. Linear backbone: start -> step_1 -> step_2 -> ... -> goal
  addEdge("start", stepNodes[0].id, "default", 0);
  for (let i = 0; i < stepNodes.length - 1; i++) {
    addEdge(stepNodes[i].id, stepNodes[i + 1].id, "correct", 1);
  }
  addEdge(stepNodes[stepNodes.length - 1].id, "goal", "correct", 1);

  // B2. Misconception edges: step -> scaffold -> step (loop back)
  for (let si = 0; si < stepNodes.length; si++) {
    const stepMiscs = operationalMisconceptions[si] || [];

    for (let mi = 0; mi < stepMiscs.length; mi++) {
      const misc = stepMiscs[mi];
      const miscId = misc.id || "misc_s" + (si + 1) + "_" + (mi + 1);
      const scaffoldId = scaffoldIdFor(si, miscId);

      if (nodeRegistry.has(scaffoldId)) {
        addEdge(stepNodes[si].id, scaffoldId, "misconception(" + miscId + ")", 2 + mi);
        addEdge(scaffoldId, stepNodes[si].id, "correct", 1);
      }
    }

    // B2b. Struggles edge to generic scaffold
    const genericId = "scaffold_generic_s" + (si + 1);
    if (nodeRegistry.has(genericId)) {
      addEdge(stepNodes[si].id, genericId, "struggles", 10);
      addEdge(genericId, stepNodes[si].id, "correct", 1);
    }
  }

  // B3. Skip edges (if profile allows)
  const shouldSkip = topo.skipEdges || (profile === "early_reader" && difficulty === "easy");
  if (shouldSkip) {
    for (let si = 0; si < stepNodes.length; si++) {
      const kcId = stepNodes[si].knowledgeComponents[0];
      const kcObj = kcs.find((k) => k.id === kcId);
      if (kcObj) {
        const skipTarget = si < stepNodes.length - 1 ? stepNodes[si + 1].id : "goal";
        addEdge(
          stepNodes[si].id,
          skipTarget,
          "skip_if_mastered(" + kcId + ", " + (kcObj.masteryThreshold || 0.85) + ")",
          0
        );
      }
    }
  }

  // ======================================
  // PHASE C: Validation (assertions)
  // ======================================
  const allNodes = [...nodeRegistry.values()];

  for (const e of edges) {
    if (!nodeRegistry.has(e.from) || !nodeRegistry.has(e.to)) {
      logger.error(
        { module: "graphforge", phase: "invariant", from: e.from, to: e.to },
        "INVARIANT VIOLATED — edge dangling"
      );
    }
  }

  if (!isReachable("start", "goal", edges)) {
    logger.error(
      { module: "graphforge", phase: "invariant" },
      "INVARIANT VIOLATED — goal not reachable from start, forcing linear"
    );
    // Emergency fix: add direct edges
    for (let i = 0; i < stepNodes.length; i++) {
      const from = i === 0 ? "start" : stepNodes[i - 1].id;
      const to = stepNodes[i].id;
      if (!edges.find((e) => e.from === from && e.to === to)) {
        edges.push({ from, to, condition: i === 0 ? "default" : "correct", priority: 1 });
      }
    }
    if (stepNodes.length > 0) {
      const last = stepNodes[stepNodes.length - 1].id;
      if (!edges.find((e) => e.from === last && e.to === "goal")) {
        edges.push({ from: last, to: "goal", condition: "correct", priority: 1 });
      }
    }
  }

  // ======================================
  // PHASE D: Build slot manifest
  // ======================================
  const slotManifest = buildSlotManifest(allNodes, hints);

  const topology = {
    totalNodes: allNodes.length,
    stepCount: stepNodes.length,
    scaffoldCount: allNodes.filter((n) => n.type === "scaffold").length,
    edgeCount: edges.length,
    hasSkipEdges: edges.some((e) => e.condition.startsWith("skip_if_mastered")),
    hasMisconceptionEdges: edges.some((e) => e.condition.startsWith("misconception")),
    hasStrugglesEdges: edges.some((e) => e.condition === "struggles"),
    profile,
    difficulty,
  };

  logger.info(
    {
      module: "graphforge",
      phase: "built",
      nodes: topology.totalNodes,
      edges: topology.edgeCount,
      scaffolds: topology.scaffoldCount,
      hasSkip: topology.hasSkipEdges,
      hasMisc: topology.hasMisconceptionEdges,
    },
    "Graph built"
  );

  return {
    graph: { nodes: allNodes, edges },
    slotManifest,
    topology,
  };
}

// ============================================================
// SLOT MANIFEST builder
// ============================================================
function buildSlotManifest(nodes, hintsByStep) {
  hintsByStep = hintsByStep || [];
  const slots = [];

  for (const node of nodes) {
    if (node.type === "step") {
      const stepIdx = parseInt((node.id || "").replace("step_", "")) - 1;
      const stepHints = hintsByStep[stepIdx] || [];

      slots.push(
        { nodeId: node.id, field: "instruction", type: "text", required: true },
        { nodeId: node.id, field: "expectedInput.value", type: "answer", required: true },
        {
          nodeId: node.id,
          field: "expectedInput.renderAs",
          type: "enum",
          options: ["image_choice", "multiple_choice", "text_input"],
        },
        {
          nodeId: node.id,
          field: "expectedInput.visualConfig.options",
          type: "options_array",
          required: true,
        },
        { nodeId: node.id, field: "hints", type: "hint_array", count: 3, existingHints: stepHints },
        { nodeId: node.id, field: "illustration", type: "illustration" },
        { nodeId: node.id, field: "audioNarration", type: "audio_text" },
        { nodeId: node.id, field: "guideMessage", type: "short_text" },
        {
          nodeId: node.id,
          field: "soundEffect",
          type: "enum",
          options: ["pop", "ding", "magic", "chime"],
        }
      );
    }
    if (node.type === "scaffold") {
      slots.push(
        { nodeId: node.id, field: "instruction", type: "text", required: true },
        { nodeId: node.id, field: "expectedInput", type: "answer_object" }
      );
    }
  }
  return slots;
}

// ============================================================
// HELPERS
// ============================================================

function isReachable(fromId, toId, edges) {
  const visited = new Set();
  const queue = [fromId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === toId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const e of edges) {
      if (e.from === current && !visited.has(e.to)) {
        queue.push(e.to);
      }
    }
  }
  return false;
}

function estimateCognitiveLoad(stepIndex, totalSteps, difficulty) {
  if (difficulty === "easy") return stepIndex === 0 ? "low" : "medium";
  if (difficulty === "hard") return stepIndex >= totalSteps - 1 ? "high" : "medium";
  return "medium";
}

function getCraStage(profile) {
  switch (profile) {
    case "pre_literate":
      return "concrete";
    case "early_reader":
      return "representational";
    default:
      return "abstract";
  }
}
