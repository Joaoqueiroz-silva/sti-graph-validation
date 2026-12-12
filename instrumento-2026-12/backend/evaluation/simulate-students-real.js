/**
 * evaluation/simulate-students-real.js — autoria com os AGENTES REAIS de produção.
 *
 * Diferente de `simulate-students.js` (que consolida os 3 alunos numa única chamada
 * enxuta), este módulo invoca os MESMOS agentes 3a/3b/3c que rodam na pipeline de
 * produção (`agents/nodes/agents3-students.js`) — INALTERADOS, com os prompts, modelos
 * e configs reais. É a versão fiel ao produto para o experimento de validação.
 *
 * O DESAFIO: os agentes de produção foram feitos para `seedProblems` que são TEMPLATES
 * (produção em massa → usam variáveis genéricas {A},{B},{C}). O experimento usa uma
 * INSTÂNCIA CONCRETA por `.brd` e precisa de valores concretos para casar a âncora
 * (wrongAnswer/result) com o grafo do especialista. Resolvemos isso SEM tocar nos
 * agentes: aterramos pelo próprio canal que eles já leem — `state.seedProblems` —
 * passando um seed concreto + a instrução de usar números concretos e só os
 * componentes da interface. Código dos agentes = byte-a-byte o de produção.
 *
 * Saída: o MESMO contrato `traces` que `simulateStudents` devolve, para ser drop-in via
 * `opts.simulate` em `authorFromEnvelopeA`:
 *   { correctPath:[{kc,action,result}],
 *     misconceptions:[{step,id,type,wrongAnswer,description,feedback,severity}],
 *     hints:[{step,text}] }
 */

import {
  agent3a_advancedStudent,
  agent3b_atRiskStudent,
  agent3c_averageStudent,
} from "../agents/nodes/agents3-students.js";
import { buildMisconceptionCatalog } from "../agents/diagnostics/step-error-catalog.js";
import { snapshotAutoRecover } from "../agents/pipeline-core.js";
import { logger } from "../lib/logger.js";

/**
 * Traduz a interface do especialista para o `interfaceBlueprint` que a produção
 * passou a usar (2026-08-22, inversão para a ordem do CTAT).
 *
 * Por que isto existe: os agentes 3a/3b/3c em produção recebem um bloco de prompt
 * derivado do blueprint — a lista ordenada de campos, quais são de escolha
 * fechada, e a regra forte de UM PASSO POR CAMPO. Sem montar o blueprint aqui, o
 * harness roda os MESMOS agentes com um prompt DIFERENTE do de produção, e o
 * oráculo passa a medir um comportamento que não é o que o produto entrega.
 *
 * O Envelope A já traz exatamente o que o blueprint precisa: os campos da tela do
 * especialista, com tipo e opções lidos do HTML que o aluno vê. Não é vazamento —
 * é a mesma tela, que é justamente o ponto do experimento de interface fixa.
 */
export function blueprintDoEnvelopeA(iface) {
  const campos = (iface?.components || [])
    .map((c) => {
      const opcoes = Array.isArray(c.opcoes) ? c.opcoes.filter((o) => String(o ?? "").trim()) : [];
      const fechado = opcoes.length >= 2;
      return {
        id: String(c.id || "").trim(),
        componente: c.type || (fechado ? "multiple_choice" : "text"),
        papel: c.descricao || c.label || c.tipo || "campo da tela",
        escolhaFechada: fechado,
        opcoes: fechado ? opcoes : null,
      };
    })
    .filter((c) => c.id);
  return campos.length ? { campos, justificativa: null } : null;
}

/** Monta o `state` que os agentes de produção esperam, a partir do Envelope A. */
function buildState(iface, opts) {
  // 2026-08-22: os componentes viajam COM SEMÂNTICA. Antes iam só `{id,type,label}`,
  // com ids opacos do CTAT (`part1operatornumpulldownmenu`), e medimos que o robô
  // simplesmente não produzia os passos de mecânica de interface — escolher a
  // operação num menu — porque nada dizia que aquilo era um seletor com opções
  // `*` e `/`. A semântica vem do HTML que o ALUNO vê, então não é vazamento: é a
  // tela. Exigir que ele adivinhasse a existência do campo era medir adivinhação.
  const components = (iface.components || []).map((c) => ({
    id: c.id,
    type: c.type,
    label: c.label,
    ...(c.tipo ? { tipoNaTela: c.tipo } : {}),
    ...(c.descricao ? { oQueE: c.descricao } : {}),
    ...(c.opcoes?.length ? { opcoes: c.opcoes } : {}),
  }));
  // Seed CONCRETO (não-template): aterra os agentes na instância real da interface.
  // Isso entra no prompt deles (serializam state.seedProblems como JSON) e neutraliza
  // a regra de "variáveis genéricas" SEM editar o código dos agentes.
  const seed = {
    problemId: 1,
    statement: iface.problem || "",
    correctAnswer: iface.correctAnswer || "",
    interface: { components },
    // NOTA (defensibilidade): este aterramento ESTENDE a regra do agente para o caso
    // concreto — não a contradiz. A produção pede variáveis genéricas porque os problemas
    // são TEMPLATES; aqui o problema é uma única instância já fixada, então a regra natural
    // é instanciar. A instrução viaja como DADO (state.seedProblems), sem editar o prompt.
    instrucoes:
      "CONTEXTO: você normalmente resolveria um TEMPLATE com variáveis genéricas ({A},{B},{C}). " +
      "AQUI, porém, o problema é uma ÚNICA INSTÂNCIA CONCRETA já fixada (não um template de " +
      "produção em massa). Portanto, para ESTA instância: " +
      "(a) instancie — use os VALORES CONCRETOS reais deste enunciado (ex.: 5, 1, 1/5) no lugar " +
      "das variáveis genéricas; " +
      "(b) FORMATO (contrato da interface fixa): em 'result' de cada passo e 'wrongAnswer' de cada " +
      "erro, escreva APENAS o VALOR ATÔMICO que iria no componente (ex.: '5','1','1/5','0/4'), " +
      "não uma frase como 'Denominador identificado: 5'; " +
      "(c) aja SOMENTE sobre os componentes listados em interface.components (vocabulário fechado); " +
      "(d) INTERFACE: cada componente traz `tipoNaTela` e `oQueE`. Um componente com " +
      '`tipoNaTela: "menu-suspenso"` é um SELETOR: a ação do aluno ali é ESCOLHER uma das ' +
      "`opcoes` (por exemplo '*' ou '/'), e escolher a errada é um erro conceitual de operação, " +
      "tão real quanto errar uma conta. Trate cada campo da tela como um passo em potencial: " +
      "se o aluno precisa preencher ou escolher algo naquele campo para resolver o problema, " +
      "isso é um passo do caminho, com seu próprio valor esperado.",
  };
  return {
    seedProblems: [seed],
    discipline: opts.discipline || iface.discipline || "Matemática",
    topic: opts.topic || iface.topic || iface.problem?.slice(0, 60) || "—",
    difficulty: iface.difficulty || opts.difficulty || "medium",
    ageGroup: opts.ageGroup || iface.ageGroup || "11",
    knowledgeComponents: (iface.knowledgeComponents || []).map((kc) => ({
      id: kc.id,
      name: kc.name || kc.id,
    })),
    // 2026-08-27: modelo de RESTRIÇÕES da tela, quando o braço o pede. Vem de
    // `validacao_ctat_2026/restricoes/<pacote>.json`, extraído do HTML da
    // interface do aluno. Só entra quando `opts.restricoesDeTela` é passado, para
    // que o braço sem ele continue byte a byte como estava na campanha de 24/08.
    ...(opts.restricoesDeTela ? { restricoesDeTela: opts.restricoesDeTela } : {}),
    // Mesma tela, mesmo prompt que a produção monta. Sem isto o harness roda os
    // mesmos agentes com instruções diferentes das que o produto usa.
    //
    // `opts.semTela` existe para o BRAÇO DE CONTROLE: rodar os mesmos agentes,
    // sobre o mesmo problema, sem o bloco de tela — que é o comportamento anterior
    // a 22/08. Sem esse braço, o efeito da inversão de ordem é afirmado e não
    // medido.
    interfaceBlueprint: opts.semTela ? null : blueprintDoEnvelopeA(iface),
    // Braço para isolar o efeito do ORÇAMENTO DE SAÍDA sobre a remediação (Q4).
    semOrcamentoDeSaida: !!opts.semOrcamento,
    // Quarta célula do 2x2: SEM tela e COM orçamento. Só assim o efeito da ORDEM
    // se separa do efeito da COMPRESSÃO DE SAÍDA.
    forcarOrcamento: !!opts.comOrcamento,
    sessionId: opts.sessionId || null,
  };
}

/** advancedTrace → correctPath[{kc,action,result}] */
function mapCorrectPath(advancedTrace) {
  const sol = advancedTrace?.solutions?.[0];
  const steps = sol?.solutionTrace || [];
  return steps.map((s) => ({
    kc: s.kcUsed || s.kc || "kc_step",
    action: s.action || "",
    result: s.result != null ? String(s.result) : "",
  }));
}

/**
 * atRiskTrace → misconceptions[] pelo CATÁLOGO UNIFICADO da produção.
 *
 * 2026-08-21 (auditoria, bloco 3): antes daqui este módulo lia SÓ o canal legado
 * (`solutions[].attempts[].solutionTrace[].error`). A produção parou de usar esse
 * canal sozinho em 18/07/2026 justamente porque ele rendia 2-3 erros POR PROBLEMA
 * (cobertura adaptativa específica de 7% no quality gate) e passou a unir com
 * `solutions[].stepDiagnostics[]`, o catálogo por-passo com `buggyRule` e pergunta
 * diagnóstica. Medir o canal que a produção abandonou subestima o sistema por
 * construção, e o viés cai justo na métrica primária (cobertura de erros).
 *
 * `buildMisconceptionCatalog` é a MESMA função que `pipeline-v8.js:188` chama —
 * não é uma reimplementação. Dedup por `misconceptionId`, stepDiagnostics vence.
 */
function mapMisconceptions(atRiskTrace) {
  return buildMisconceptionCatalog(atRiskTrace).map((mc, i) => ({
    step: Number.isFinite(mc.stepIndex) ? mc.stepIndex : 1,
    id: mc.id || `misc_${i + 1}`,
    type: mc.type || "conceptual_error",
    wrongAnswer: mc.wrongAnswer != null ? String(mc.wrongAnswer) : "",
    description: mc.description || "",
    buggyRule: mc.buggyRule || "",
    diagnosticQuestion: mc.diagnosticQuestion || "",
    feedback: mc.feedback || "",
    severity: mc.severity || "moderate",
    kc: mc.kcId || "",
  }));
}

/** Conta erros do catálogo por canal de origem — vai para a proveniência da corrida. */
function catalogProvenance(atRiskTrace) {
  const legado = new Set();
  for (const sol of atRiskTrace?.solutions || [])
    for (const att of sol.attempts || [])
      for (const t of att.solutionTrace || [])
        if (t?.isCorrect === false && t?.error?.misconceptionId)
          legado.add(String(t.error.misconceptionId));
  const porPasso = new Set();
  for (const sol of atRiskTrace?.solutions || [])
    for (const d of sol.stepDiagnostics || [])
      for (const e of d.errors || [])
        if (e?.misconceptionId) porPasso.add(String(e.misconceptionId));
  return { canalLegado: legado.size, canalStepDiagnostics: porPasso.size };
}

/** averageTrace → hints[] (achata os 4 níveis de hintsNeeded por passo com hesitação) */
function mapHints(averageTrace) {
  const out = [];
  for (const sol of averageTrace?.solutions || []) {
    for (const t of sol.solutionTrace || []) {
      if (!t || !Array.isArray(t.hintsNeeded)) continue;
      for (const h of t.hintsNeeded) {
        const text = typeof h === "string" ? h : h.message || "";
        if (text) out.push({ step: t.step || 1, text });
      }
    }
  }
  return out;
}

/**
 * Roda os 3 agentes REAIS sobre a interface fixa e devolve os `traces` no contrato
 * que `authorGraphForInterface` consome. Drop-in para `opts.simulate`.
 * @param {object} iface  Envelope A { problem, components, correctAnswer, knowledgeComponents }
 * @param {object} [opts] { discipline?, topic?, ageGroup?, difficulty?, sessionId? }
 */
export async function simulateStudentsReal(iface, opts = {}) {
  const state = buildState(iface, opts);
  const t0 = Date.now();
  // 2026-08-22: trace RECUPERADO de resposta truncada não é o mesmo que trace
  // íntegro. O parser passou a salvar o prefixo válido em vez de lançar — o que é
  // melhor —, mas se isso não for registrado, um problema com trace pela metade
  // entra no relatório indistinguível de um problema em que o robô simplesmente
  // não cobriu os erros. São coisas diferentes: uma é instabilidade do modelo, a
  // outra é capacidade pedagógica.
  const recuperacoesAntes = snapshotAutoRecover();
  // 2026-08-21: o erro do agente era engolido. Sem ele, "o robô não cobriu o
  // erro" e "o modelo devolveu JSON truncado" viram o mesmo número no relatório,
  // e são coisas diferentes: uma é capacidade pedagógica, a outra é instabilidade
  // de saída. O motivo agora viaja na proveniência da corrida.
  const errosDeAgente = [];
  const safe = (p, tag) =>
    p.catch((e) => {
      logger.error({ module: "eval-real", agent: tag, err: e.message }, `${tag} falhou`);
      errosDeAgente.push({ agente: tag, erro: String(e.message || e).slice(0, 300) });
      return {};
    });

  // Orquestração ESPELHA a produção (pipeline-v8.js:420-453): 3a/3b em paralelo; 3c CONDICIONAL.
  const [adv, risk] = await Promise.all([
    safe(agent3a_advancedStudent(state), "3a"),
    safe(agent3b_atRiskStudent(state), "3b"),
  ]);

  // skip3c idêntico ao da produção: pula 3c se 3a vazio OU 3b já tem ≥3 misconceptions
  // (otimização de custo real do produto). opts.always3c força os 3 (estudo de capacidade plena).
  const advOk = !!adv.advancedTrace?.solutions?.length;
  const riskMiscCount = (risk.atRiskTrace?.solutions || []).reduce(
    (s, sol) =>
      s +
      (sol.attempts || []).reduce(
        (ss, a) => ss + (a.solutionTrace || []).filter((tr) => tr.error?.misconceptionId).length,
        0
      ),
    0
  );
  const skip3c = !opts.always3c && (!advOk || riskMiscCount >= 3);
  const avg = skip3c ? {} : await safe(agent3c_averageStudent(state), "3c");

  const traces = {
    correctPath: mapCorrectPath(adv.advancedTrace),
    misconceptions: mapMisconceptions(risk.atRiskTrace),
    hints: mapHints(avg.averageTrace),
  };
  // Proveniência da corrida: de que canal veio cada erro, e se algum agente caiu.
  traces._provenance = {
    errosDeAgente,
    tracesRecuperadosDeTruncamento: snapshotAutoRecover() - recuperacoesAntes,
    ...catalogProvenance(risk.atRiskTrace),
    agente3aOk: !!adv.advancedTrace?.solutions?.length,
    agente3bOk: !!risk.atRiskTrace?.solutions?.length,
    agente3cRodou: !skip3c,
    fallbackCaminhoCorreto: false,
  };

  if (!traces.correctPath.length) {
    // Fallback mínimo: o grafo ainda sai válido se o 3a falhar. 2026-08-21: isso
    // MASCARAVA falha de agente (e, sem chave de API, uma campanha inteira vazia
    // passava como sucesso). Agora fica marcado na proveniência e o executor
    // conta o problema como FALHA do braço em vez de silenciar.
    traces.correctPath = [
      { kc: "kc_solve", action: "Resolver o problema", result: iface.correctAnswer || "" },
    ];
    traces._provenance.fallbackCaminhoCorreto = true;
  }

  logger.info(
    {
      module: "eval-real",
      elapsedMs: Date.now() - t0,
      steps: traces.correctPath.length,
      miscs: traces.misconceptions.length,
      hints: traces.hints.length,
      ran3c: !skip3c,
      agents: skip3c ? "3a+3b (3c pulado, como produção)" : "3a+3b+3c (produção, inalterados)",
    },
    "Autoria com agentes reais concluída"
  );

  return traces;
}
