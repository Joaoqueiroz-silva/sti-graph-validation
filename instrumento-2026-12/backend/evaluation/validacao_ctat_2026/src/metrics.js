/**
 * src/metrics.js — Q1 a Q5, reconstruídas em 21/08/2026.
 *
 * A versão anterior (`metrics-q1-q5.js`) tinha quatro defeitos que INVERTIAM o
 * sinal: um robô que copiasse o grafo do especialista tirava zero em Q1, Q3b e
 * Q4, e um robô que não previsse erro nenhum tirava nota máxima nos três. As
 * causas estão documentadas caso a caso abaixo, junto do conserto.
 *
 * REGRA GERAL desta reescrita: nenhuma métrica devolve 1,00 por vacuidade.
 * Quando o problema não permite medir (o especialista não catalogou erro, o robô
 * não produziu misconception, não há dica de referência), a métrica devolve
 * `{ value: null, applicable: false, reason }` e o agregador a EXCLUI do
 * denominador, reportando quantos casos saíram. Premiar o vazio foi exatamente o
 * que fez o domínio 6.01 produzir veredito "não-inferior" a partir de zero
 * informação.
 */

import { auditBehaviorGraph } from "../../../agents/behavior-graph-integrity.js";
import { intrinsicReport } from "../../graph-hallucination.js";
import { canonAnswer, canon } from "../../schema.js";
import { traceInclusion, projectedPath, passosComparaveis } from "../../functional-equivalence.js";
import {
  casamentoNaOrdemAceita,
  restringirPrecedencia,
  temParLivre,
  lcsDeRotulos,
} from "../../ordem-aceita.js";

/**
 * ÂNCORA DE COMPARAÇÃO — estrita e permissiva.
 *
 * A âncora é o que decide se o erro do robô "é o mesmo" erro do especialista.
 * Desde 27/06/2026 ela é semântica (`canonAnswer`), justamente para não punir
 * grafia: `0/4` e `0` são o mesmo valor, `2/8` e `1/4` também. O pré-registro
 * registra o motivo: "sem isso, o F1 penalizava o robô por escrever a MESMA
 * resposta de forma diferente do especialista, inflando a diferença estrutural
 * com um artefato de grafia".
 *
 * O piloto de 21/08/2026 encontrou o mesmo artefato numa forma nova: o agente
 * escreve `part1percentareainput = 0.5` em vez de `0.5`, ou seja, o nome do
 * campo colado no valor. Num caso observado, o robô previu o erro CERTO e o
 * ancorou no estado CERTO, e a medição deu zero nos dois eixos por causa da
 * grafia.
 *
 * Em vez de escolher uma das duas regras depois de ver os resultados, o
 * experimento passa a reportar as DUAS:
 *   estrita    → o que existe hoje. É o PISO da cobertura.
 *   permissiva → descarta `campo =` quando `campo` é literalmente um componente
 *                da tela que o robô recebeu no Envelope A. É o TETO.
 * A distância entre as duas é, ela mesma, uma medida: quanto o agente desobedece
 * o contrato de valor atômico.
 *
 * Travas para a permissiva não virar porta dos fundos:
 *   - só descarta o prefixo se ele for um id de componente do Envelope A;
 *   - só aceita UMA atribuição. `a = 1, b = 2` é lista de dados, não resposta;
 *   - é aplicada aos dois lados. No lado do especialista é no-op, porque o
 *     `.brd` sempre grava valor atômico.
 */
export function criarAncora(camposDaInterface = null, modo = "estrita") {
  const campos = camposDaInterface
    ? new Set([...camposDaInterface].map((c) => String(c).toLowerCase()))
    : null;
  if (modo !== "permissiva" || !campos) return (v) => canonAnswer(v);
  return (v) => {
    const bruto = String(v ?? "").trim();
    if (bruto.includes(",") || (bruto.match(/=/g) || []).length !== 1) return canonAnswer(bruto);
    const m = bruto.match(/^\s*([A-Za-z_][A-Za-z0-9_.\- ]*?)\s*=\s*(.+)$/);
    if (!m || !campos.has(m[1].trim().toLowerCase())) return canonAnswer(bruto);
    return canonAnswer(m[2].trim());
  };
}

/** Fração das respostas erradas escritas como valor atômico, do jeito contratado. */
export function obedienciaDeFormato(misconceptions = [], camposDaInterface = null) {
  const estrita = criarAncora(null, "estrita");
  const permissiva = criarAncora(camposDaInterface, "permissiva");
  const itens = misconceptions.filter((m) => String(m.wrongAnswer ?? "").trim() !== "");
  if (!itens.length)
    return { value: null, applicable: false, reason: "sem misconception para avaliar" };
  const atomicas = itens.filter((m) => estrita(m.wrongAnswer) === permissiva(m.wrongAnswer));
  return {
    value: round(atomicas.length / itens.length),
    applicable: true,
    reason: null,
    total: itens.length,
    atomicas: atomicas.length,
    naoAtomicas: itens
      .filter((m) => estrita(m.wrongAnswer) !== permissiva(m.wrongAnswer))
      .map((m) => m.wrongAnswer),
  };
}

const NA = (reason, extra = {}) => ({ value: null, applicable: false, reason, ...extra });
const ok = (value, extra = {}) => ({
  value: round(value),
  applicable: true,
  reason: null,
  ...extra,
});

// ═══════════════════════════════════════════════════════════════════════════
// Q1 — INTEGRIDADE ESTRUTURAL
// ═══════════════════════════════════════════════════════════════════════════
/**
 * Defeito anterior (D1): testava `audit.fatal === false`, e `auditBehaviorGraph`
 * NÃO devolve `fatal` (isso é de `enforceBehaviorGraphIntegrity`). Como
 * `undefined === false` é falso, Q1 reprovava TODO grafo, inclusive um íntegro
 * com `ok: true`. Consultava também três campos inexistentes
 * (`missingGraphStepNodes`, `unreachableScaffolds`, `wrongScaffoldReturns`) e
 * nunca checava a conectividade que o README prometia.
 *
 * Conserto: usa os campos reais das DUAS barreiras já existentes no projeto —
 * o auditor de invariantes (`behavior-graph-integrity`) e o detector de
 * alucinação estrutural (`graph-hallucination`, exigido pela Emenda 1.3 do
 * pré-registro: sinal DURO barra o grafo, e grafo barrado conta como FALHA do
 * robô naquele exercício, nunca exclusão silenciosa).
 */
export function q1Integridade(graph) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    return { value: 0, applicable: true, reason: null, defeitos: ["grafo ausente ou malformado"] };
  }
  const audit = auditBehaviorGraph(graph);
  const halluc = intrinsicReport(graph);

  const defeitos = [];
  if (!audit.hasStart) defeitos.push("sem nó start");
  if (!audit.hasGoal) defeitos.push("sem nó goal");
  if (!audit.connected) defeitos.push("start não alcança goal (BFS)");
  if (audit.dangling?.length)
    defeitos.push(`${audit.dangling.length} aresta(s) para nó inexistente`);
  if (audit.canonicalBackboneViolations?.length)
    defeitos.push(`${audit.canonicalBackboneViolations.length} violação(ões) de backbone canônico`);
  if (audit.scaffoldsWithoutEntry?.length)
    defeitos.push(`${audit.scaffoldsWithoutEntry.length} scaffold(s) sem entrada`);
  if (audit.scaffoldReturnMismatches?.length)
    defeitos.push(`${audit.scaffoldReturnMismatches.length} scaffold(s) com retorno errado`);
  if (audit.orphanMisconceptions?.length)
    defeitos.push(`${audit.orphanMisconceptions.length} misconception(s) sem aresta`);
  if (audit.invalidScaffoldRefs?.length)
    defeitos.push(`${audit.invalidScaffoldRefs.length} referência(s) de scaffold inválida(s)`);

  for (const [nome, lista] of Object.entries(halluc.hard)) {
    if (Array.isArray(lista) && lista.length)
      defeitos.push(`alucinação dura: ${nome} (${lista.length})`);
  }

  const integro = defeitos.length === 0 && audit.ok === true && halluc.hallucinationFlag === false;
  return {
    value: integro ? 1 : 0,
    applicable: true,
    reason: null,
    defeitos,
    auditOk: audit.ok === true,
    alucinacaoDura: halluc.hallucinationFlag === true,
    scoreMole: halluc.softViolations,
    violationRate: halluc.violationRate,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Q2 — COBERTURA DE ERROS (recall direcional conceitual)
// ═══════════════════════════════════════════════════════════════════════════
/**
 * Métrica PRIMÁRIA, conforme a Emenda 1.1 do pré-registro: recall direcional
 * (Tversky 1977, α=0 β=1) das misconceptions do especialista cobertas pelo robô,
 * ancorado em `canonAnswer(wrongAnswer)`. Precision NÃO entra: para uma
 * ferramenta generativa ela conflaria "extra válido não catalogado" com "extra
 * errado", e quem separa os dois é o juiz cego (Q5).
 *
 * Defeito anterior: `R.size === 0 ? 1.0` — devolvia cobertura perfeita quando o
 * especialista não tinha erro nenhum. Num pacote inteiro sem ramo de erro (6.01)
 * isso produzia 100% em todos os problemas e veredito favorável a partir de zero
 * informação. Agora esse caso é `applicable: false`.
 */
export function q2Cobertura(expert, robot, opts = {}) {
  const excluirMecanicas = opts.excluirMecanicas !== false;
  const ancora = opts.ancora || ((v) => canonAnswer(v));
  const conceituais = (expert.misconceptions || []).filter(
    (m) => !(excluirMecanicas && m.mechanical)
  );
  const R = new Set(conceituais.map((m) => ancora(m.wrongAnswer)).filter(Boolean));
  const C = new Set((robot.misconceptions || []).map((m) => ancora(m.wrongAnswer)).filter(Boolean));

  // Linha auditável: a cobertura CRUA (com as mecânicas) segue reportada ao lado.
  const Rcru = new Set(
    (expert.misconceptions || []).map((m) => ancora(m.wrongAnswer)).filter(Boolean)
  );
  const cobertaCru = [...Rcru].filter((r) => C.has(r)).length;

  if (R.size === 0) {
    return NA("o especialista não catalogou nenhum erro conceitual neste problema", {
      referencia: 0,
      candidato: C.size,
      coberturaCrua: Rcru.size ? round(cobertaCru / Rcru.size) : null,
      extras: [...C],
    });
  }
  const intersecao = [...R].filter((r) => C.has(r));
  const faltantes = [...R].filter((r) => !C.has(r));
  const extras = [...C].filter((c) => !R.has(c));
  return ok(intersecao.length / R.size, {
    referencia: R.size,
    candidato: C.size,
    intersecao,
    faltantes,
    extras,
    coberturaCrua: Rcru.size ? round(cobertaCru / Rcru.size) : null,
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// Q3 — ELEMENTOS NO LUGAR CERTO
// ═══════════════════════════════════════════════════════════════════════════
/**
 * Alinha os passos do especialista com os do robô por LCS sobre a âncora
 * semântica da resposta (com fallback no KC). Devolve ÍNDICE_E → ÍNDICE_R.
 *
 * 2026-08-23 — por que índice e não chave. Até aqui esta função devolvia
 * Map<chave,chave>, e a chave é o VALOR canônico da resposta do passo. Duas
 * consequências, ambas medidas:
 *
 *   1. o mapa era a IDENTIDADE em 1097 de 1097 entradas nas cinco campanhas,
 *      porque o LCS casa por âncora e a âncora É a chave. Logo
 *      `mapa.get(x) === x` sempre, e Q3b/Q3c testavam igualdade de valor
 *      acreditando testar posição;
 *   2. `Map` colapsa chave repetida. No 8.12, 88,6% dos passos do especialista
 *      têm chave repetida (o valor "50" está em quatro campos da mesma tela) e
 *      83,3% dos erros conceituais estão ancorados nesses passos, então das
 *      quatro ocorrências sobrava uma e as outras três perdiam o alinhamento.
 *
 * O critério objetivo de que o conserto está certo é o oráculo sobre o corpus
 * real (`__tests__/oraculo-corpus-real.test.mjs`): o gabarito contra ele mesmo
 * tem que dar 1,00 nos 43 problemas. Com chave dava 0,995 e 0,979.
 */
export function alinharPassos(expertSteps = [], robotSteps = []) {
  const chave = (s) => canonAnswer(s.answer ?? "") || (s.kc ? "kc:" + canon(s.kc) : "");
  const E = expertSteps.map((s) => ({ key: s.key, anchor: chave(s) }));
  const R = robotSteps.map((s) => ({ key: s.key, anchor: chave(s) }));
  const dp = Array.from({ length: E.length + 1 }, () => new Array(R.length + 1).fill(0));
  for (let i = 1; i <= E.length; i++)
    for (let j = 1; j <= R.length; j++)
      dp[i][j] =
        E[i - 1].anchor && E[i - 1].anchor === R[j - 1].anchor
          ? dp[i - 1][j - 1] + 1
          : Math.max(dp[i - 1][j], dp[i][j - 1]);
  const mapa = new Map();
  let i = E.length,
    j = R.length;
  while (i > 0 && j > 0) {
    if (E[i - 1].anchor && E[i - 1].anchor === R[j - 1].anchor) {
      mapa.set(i - 1, j - 1);
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
    else j--;
  }
  return mapa;
}

/** Q3a — o caminho do especialista cabe no do robô? (inclusão de traços, stutter-insensitive) */
export function q3aEstados(expert, robot) {
  const E = projectedPath(expert);
  if (!E.length) return NA("o especialista não tem passo com âncora comparável");
  return ok(traceInclusion(expert, robot), {
    passosEspecialista: E.length,
    passosRobo: projectedPath(robot).length,
  });
}

/**
 * Q3a por ORDEM ACEITA — quantos passos do especialista cabem no caminho do robô
 * em alguma ordem que o tutor do especialista aceita?
 *
 * 2026-12-12 (Emenda 6). O Q3a acima compara com a ordem em que o especialista
 * DEMONSTROU os passos. O `.brd` declara quais passos têm ordem obrigatória e
 * quais não têm (`<EdgesGroups>`), e o gabarito percorrido em outra ordem que o
 * próprio tutor aceita tirava, no Q3a acima, cerca de 66% no 8.12, 79% no 7.15,
 * 75% no 6.27 e 77% no 7.12. Esta leitura dá 1,00 nesses casos, e continua
 * dando menos de 1,00 quando o robô contraria uma ordem que o especialista
 * declarou obrigatória (os dois lados do oráculo estão em
 * `__tests__/oraculo-ordem-e-variante.test.mjs`).
 *
 * Duas diferenças em relação ao Q3a, e só duas:
 *   1. a ordem cobrada é a que o grafo do especialista declara, não a da
 *      demonstração;
 *   2. conta-se o PASSO (cada campo preenchido), não a sequência de valores
 *      distintos: o colapso de repetições consecutivas depende da ordem da
 *      demonstração e não tem definição quando a ordem é livre.
 * Para as duas não se confundirem, o resultado traz `naOrdemDaDemonstracao`, a
 * mesma conta por passo com a ordem fixa. A distância entre os dois números é o
 * efeito da ordem, isolado; a distância entre `naOrdemDaDemonstracao` e o Q3a é
 * o efeito de contar por passo.
 *
 * O Q3a continua sendo calculado e reportado como sempre foi. Q3b e Q3c NÃO
 * mudam nesta emenda: eles ancoram erro e dica na POSIÇÃO do passo, e com
 * valores repetidos em passos sem ordem obrigatória o valor não identifica a
 * posição (seria preciso o campo). Seguem lidos como piso.
 */
export function q3aOrdemAceita(expert, robot) {
  const E = passosComparaveis(expert);
  if (!E.length) return NA("o especialista não tem passo com âncora comparável");
  const rotulosE = E.map((p) => p.ancora);
  const rotulosR = passosComparaveis(robot).map((p) => p.ancora);
  // Sem ordem declarada no grafo (lado do robô, grafo escrito à mão, referência
  // legada), vale a ordem em que os passos vêm: totalmente ordenado.
  const total = E.map((_, j) => Array.from({ length: j }, (_x, i) => i));
  const precede = Array.isArray(expert.ordem?.precede)
    ? restringirPrecedencia(
        expert.ordem.precede,
        E.map((p) => p.indice)
      )
    : total;
  const aceita = casamentoNaOrdemAceita(rotulosE, precede, rotulosR);
  const fixa = lcsDeRotulos(rotulosE, rotulosR);
  return ok(aceita.casados / E.length, {
    passosEspecialista: E.length,
    passosRobo: rotulosR.length,
    casados: aceita.casados,
    naOrdemDaDemonstracao: round(fixa / E.length),
    ordemLivre: temParLivre(precede),
    exato: aceita.exato,
  });
}

/**
 * Q3b — dos erros que o robô ACERTOU em cobertura, quantos ele pôs no estado
 * equivalente ao do especialista?
 *
 * Defeito anterior (D2): o parser gravava `stepKey: null` em toda misconception
 * do especialista, então `stateMap.get(null)` era sempre `undefined` e o
 * contador jamais incrementava. Resultado: 0 quando o robô casava algum erro e
 * 1,00 (pelo guard) quando não casava nenhum — a métrica andava ao CONTRÁRIO da
 * qualidade. O conserto está em `parse-ctat-brd.js`, que agora ancora cada
 * aresta de erro no estado de origem (`sourceID`).
 */
export function q3bErrosNoLugar(expert, robot, opts = {}) {
  const excluirMecanicas = opts.excluirMecanicas !== false;
  const ancora = opts.ancora || ((v) => canonAnswer(v));
  const mapa = alinharPassos(expert.steps, robot.steps);
  const conceituais = (expert.misconceptions || []).filter(
    (m) => !(excluirMecanicas && m.mechanical)
  );
  // 2026-08-23: `first-wins` aqui era o que impedia até o gabarito de tirar 1,00
  // contra ele mesmo (0,995 no 8.12, 0,979 no 6.17). Quando o robô cataloga a
  // MESMA resposta errada em dois passos diferentes — o que o especialista também
  // faz — guardar só a primeira condena a segunda. Guardamos todas as
  // candidatas e o erro conta como no lugar certo se ALGUMA delas está na
  // posição esperada.
  const roboPorChave = new Map();
  for (const m of robot.misconceptions || []) {
    const k = ancora(m.wrongAnswer);
    if (!k) continue;
    if (!roboPorChave.has(k)) roboPorChave.set(k, []);
    roboPorChave.get(k).push(m);
  }

  let casados = 0,
    noLugar = 0;
  const detalhes = [];
  for (const em of conceituais) {
    const k = ancora(em.wrongAnswer);
    const candidatas = k ? roboPorChave.get(k) : null;
    if (!candidatas?.length) continue; // erro não coberto: é falha de Q2, não de posição
    casados++;
    const esperado = Number.isInteger(em.stepIndex) ? mapa.get(em.stepIndex) : undefined;
    const acertou =
      Number.isInteger(esperado) && candidatas.some((rm) => rm.stepIndex === esperado);
    if (acertou) noLugar++;
    detalhes.push({
      erro: k,
      passoEspecialista: em.stepIndex ?? em.stepKey,
      esperadoNoRobo: esperado ?? null,
      passoRobo: candidatas.map((rm) => rm.stepIndex ?? rm.stepKey),
      acertou,
    });
  }
  if (casados === 0)
    return NA("nenhum erro do especialista foi coberto pelo robô, não há posição a avaliar", {
      errosConceituaisEspecialista: conceituais.length,
    });
  if (mapa.size === 0)
    return NA("nenhum passo do especialista alinhou com um passo do robô", {
      errosCasados: casados,
    });
  return ok(noLugar / casados, { errosCasados: casados, noLugar, detalhes });
}

/**
 * Q3c — os passos que o especialista julgou merecer dica também têm dica no robô?
 *
 * Defeito anterior (D3): lia `expertNeutral.hints`, que nunca existiu (o parser
 * guardava em `hintsPerCorrectStep`), e do outro lado `normalizeEducaoff` nem
 * devolvia `hints`. Dois vazios, guard dispara, 1,00 constante. As 432 dicas de
 * aresta do 6.17 não entravam em conta nenhuma. Consertado nos dois lados, mais
 * a injeção das dicas do agente 3c no grafo (`author-graph.js`), que em produção
 * é feita pelo Agent 6.
 */
export function q3cDicasNoLugar(expert, robot) {
  const mapa = alinharPassos(expert.steps, robot.steps);
  // 2026-08-23: mesma correção do Q3b — posição, não valor (ver alinharPassos).
  const passosComDica = new Set(
    (expert.hints || []).map((h) => h.stepIndex).filter(Number.isInteger)
  );
  if (passosComDica.size === 0) return NA("o especialista não tem dica ancorada em passo");
  const dicasRobo = new Set((robot.hints || []).map((h) => h.stepIndex).filter(Number.isInteger));
  if (mapa.size === 0) return NA("nenhum passo do especialista alinhou com um passo do robô");

  let avaliados = 0,
    cobertos = 0;
  const detalhes = [];
  for (const passo of passosComDica) {
    const esperado = mapa.get(passo);
    if (!Number.isInteger(esperado)) continue; // passo que o robô nem tem: é falha de Q3a
    avaliados++;
    const tem = dicasRobo.has(esperado);
    if (tem) cobertos++;
    detalhes.push({ passoEspecialista: passo, esperadoNoRobo: esperado, temDica: tem });
  }
  if (avaliados === 0)
    return NA("nenhum passo com dica do especialista tem correspondente no robô", {
      passosComDicaEspecialista: passosComDica.size,
    });
  return ok(cobertos / avaliados, {
    passosAvaliados: avaliados,
    cobertos,
    niveisMediosEspecialista: round(mediaNiveis(expert.hints)),
    niveisMediosRobo: round(mediaNiveis(robot.hints)),
    detalhes,
  });
}

function mediaNiveis(hints = []) {
  const porPasso = new Map();
  for (const h of hints) porPasso.set(h.stepKey, (porPasso.get(h.stepKey) || 0) + 1);
  const vs = [...porPasso.values()];
  return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : 0;
}

// ═══════════════════════════════════════════════════════════════════════════
// Q4 — ADEQUAÇÃO DA REMEDIAÇÃO
// ═══════════════════════════════════════════════════════════════════════════
/**
 * Defeito anterior (D4): lia `m.feedback` no esquema neutro, e o normalizador
 * DESCARTAVA esse campo. O texto chegava sempre vazio, então Q4 dava 0 sempre
 * que houvesse misconception e 1,00 quando não houvesse. Além disso o critério de
 * "2ª pessoa" era a negação de um único padrão no início da string, o que aprova
 * quase qualquer texto, e o anti-vazamento procurava duas frases exatas.
 *
 * Reescrita com quatro critérios DETERMINÍSTICOS e testáveis, aplicados
 * IDENTICAMENTE ao robô e ao especialista. Isso é o ponto: em vez de comparar o
 * robô com um ideal inventado, Q4 devolve a taxa dos dois lados no MESMO
 * instrumento, e o especialista vira a régua daquele problema. Sem anotação
 * humana esta métrica é uma triagem objetiva, não um juízo pedagógico — e o
 * relatório declara isso. Os itens ficam exportados para anotação humana.
 */
export function q4Remediacao(neutral, respostaCorreta = "") {
  const miscs = (neutral.misconceptions || []).filter((m) => !m.mechanical);
  if (miscs.length === 0) return NA("o grafo não tem misconception conceitual para avaliar");

  const alvo = canonAnswer(respostaCorreta);
  const textos = miscs.map((m) => String(m.feedback || m.description || "").trim());
  const contagem = new Map();
  for (const t of textos) {
    const k = canon(t);
    if (k) contagem.set(k, (contagem.get(k) || 0) + 1);
  }

  const itens = miscs.map((m, i) => {
    const texto = textos[i];
    const errado = String(m.wrongAnswer ?? "").trim();

    // C1 substância: existe texto de remediação com conteúdo.
    const c1 = texto.length >= 20;
    // C2 texto único no grafo. NÃO entra na adequação do item: é propriedade do
    //    CONJUNTO, não do item, e misturá-la numa conjunção por item é erro de
    //    categoria. Duas consequências medidas em 22/08 que obrigaram a separação:
    //    (a) o especialista do CTAT reusa a mesma buggyMessage entre misconceptions
    //    do mesmo problema, e tirava 0/11 aqui em 19 de 19 problemas do 8.12;
    //    (b) a taxa cai MECANICAMENTE quando o catálogo cresce, então um braço que
    //    prevê o dobro de erros parece "remediar pior" sem que nenhum texto tenha
    //    piorado. Continua calculada e reportada, agora como descritor à parte.
    const c2 = texto.length > 0 && (contagem.get(canon(texto)) || 0) === 1;
    // C3 dirigido: fala COM o aluno sobre o erro dele — cita o valor que ele
    //    digitou, ou se dirige a ele (pronome de 2ª pessoa ou imperativo). É um
    //    teste de ENDEREÇAMENTO, não de especificidade: mede se o texto fala com
    //    alguém, não se fala bem. Sem heurística de comprimento, porque premiar
    //    tamanho premiaria verborragia.
    const c3 = (errado !== "" && citaValor(texto, errado)) || segundaPessoa(texto);
    // C4 anti-revelação: não entrega a resposta correta como valor isolado.
    const c4 = !alvo || !citaValor(texto, respostaCorreta);

    return {
      misconception: m.key,
      wrongAnswer: errado,
      texto,
      c1,
      c2,
      c3,
      c4,
      adequado: c1 && c3 && c4,
    };
  });

  const adequados = itens.filter((i) => i.adequado).length;
  const unicos = itens.filter((i) => i.c2).length;
  return ok(adequados / itens.length, {
    avaliados: itens.length,
    adequados,
    // Descritor à parte, deliberadamente FORA do valor de Q4: quanto do texto de
    // remediação é único no grafo. Comparar entre braços só faz sentido controlando
    // o tamanho do catálogo, e o especialista do CTAT pontua 0 aqui por convenção
    // de autoria, não por defeito.
    textoUnico: round(unicos / itens.length),
    porCriterio: {
      substancia: itens.filter((i) => i.c1).length,
      dirigido: itens.filter((i) => i.c3).length,
      antiRevelacao: itens.filter((i) => i.c4).length,
    },
    porCriterioForaDoValor: { textoUnico: unicos },
    itens,
  });
}

/** Minúsculas sem acento, PRESERVANDO os espaços (para regex com fronteira de palavra). */
function semAcento(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * O valor aparece no texto como valor ISOLADO?
 *
 * A fronteira precisa aceitar pontuação depois ("a resposta é 2/5,") e recusar
 * o valor embutido em outro número ("12/5", "2/50"). Por isso o lookbehind
 * bloqueia dígito, barra e ponto, e o lookahead bloqueia só dígito e barra.
 * A primeira versão desta função incluía a vírgula no lookahead e por isso NÃO
 * detectava justamente o caso mais comum de vazamento — o teste pegou.
 */
function citaValor(texto, valor) {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return false;
  const alvo = semAcento(texto);
  const formas = new Set([bruto, canonAnswer(bruto)].map((f) => semAcento(f)).filter(Boolean));
  for (const f of formas) {
    const esc = f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?<![\\w/.])${esc}(?![\\w/])`).test(alvo)) return true;
  }
  return false;
}

/**
 * Fala com o aluno em 2ª pessoa? Testa no texto SEM acento: em JavaScript `\b`
 * não é fronteira de palavra depois de "ê", então /você\b/ falhava em
 * "Você inverteu..." — outro defeito que o teste-oráculo pegou.
 *
 * 2026-08-22: a lista só tinha pronomes em PORTUGUÊS, e o corpus do CTAT é em
 * INGLÊS. Resultado medido: o especialista tirava 0/11 neste critério em 19 de 19
 * problemas do 8.12, com textos como "No, this is not correct. You are meant to
 * use the number before any scaling". Uma régua que reprova o autor de referência
 * não mede qualidade, mede idioma.
 */
function segundaPessoa(texto) {
  const t = semAcento(texto);
  if (/\b(voce|vc|tu|teu|tua|teus|tuas|seu|sua|seus|suas|you|your|yours|yourself)\b/.test(t)) {
    return true;
  }
  // Endereçamento por IMPERATIVO, que é 2ª pessoa sem pronome. O especialista do
  // 6.27 escreve "Wrong! This number belongs to the Larz side. For this side, try
  // finding the number that can be obtained..." — fala com o aluno sobre o erro
  // dele o tempo todo, e sem esta linha tirava 0 em 11 de 16 problemas.
  return /\b(tente|verifique|confira|olhe|observe|note|lembre|reveja|conte|use|encontre|considere|compare|try|check|look|note|remember|review|count|use|find|consider|compare)\b/.test(
    t
  );
}

function round(x) {
  return Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x;
}
