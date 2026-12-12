/**
 * evaluation/parse-ctat-brd.js — Parser do `.brd` do CTAT (Example-tracing v4.0).
 *
 * O `.brd` é um XML `<stateGraph>` que contém A INTERFACE e O GRAFO do especialista
 * juntos. Para o experimento de validação por não-inferioridade precisamos separá-lo
 * em DOIS ENVELOPES, e o robô só pode tocar no Envelope A (autora CEGO):
 *
 *   - Envelope A (→ agentes): { problem, components[], correctAnswer, knowledgeComponents[] }.
 *     NADA mais — sem caminho correto, sem misconceptions, sem dicas, sem arestas.
 *   - Envelope B (→ só comparação): grafo do especialista em esquema NEUTRO (schema.js):
 *     steps (passos corretos), misconceptions (com wrongAnswer = âncora), transitions, hints.
 *
 * Anatomia (ver docs/HANDOFF-VALIDACAO-GRAFOS.md):
 *   <stateGraph startStateNodeName=… tutorType="Example-tracing Tutor">
 *     <startNodeMessages> … Selection=statement, Action=UpdateTextArea, Input=<enunciado>
 *     <node><uniqueID><text>…           (estados; doneState="true" = goal)
 *     <edge><actionLabel><message><properties> Selection/Action/Input (a tripla SAI),
 *           <buggyMessage> <successMessage> <hintMessage>* <actionType>, e <sourceID>/<destID>
 *     <productionRule><ruleName>…<label>…  (os KCs / skills, num bloco GLOBAL no fim)
 *
 * 2026-06-26: GOTCHA — o classificador de misconception é o <actionType> da aresta
 *   ("Ação com erro" vs "Ação Correta"), NÃO a presença de <buggyMessage>: arestas
 *   CORRETAS também carregam buggyMessage (em 01watermelon, 15/16 têm, mas só 8 são erro).
 *   Usar buggyMessage como critério contaminaria o Envelope B com passos corretos.
 *   actionType é localizado (PT-BR aqui) → casamos /erro|incorrect|buggy/ vs /correta|correct/.
 */

import { parse } from "node-html-parser";
import { canon, canonAnswer, normalizeNeutral } from "./schema.js";
import { precedenciaDoCaminho } from "./ordem-aceita.js";

// ───────────────────────── helpers de travessia (case-sensitive) ─────────────────────────
// node-html-parser baixa caixa em seletores CSS; por isso navegamos por rawTagName na árvore.

function findAll(node, tag, acc = []) {
  for (const c of node.childNodes || []) {
    if (c.rawTagName === tag) acc.push(c);
    findAll(c, tag, acc);
  }
  return acc;
}

function findFirst(node, tag) {
  for (const c of node.childNodes || []) {
    if (c.rawTagName === tag) return c;
    const r = findFirst(c, tag);
    if (r) return r;
  }
  return null;
}

/** O enunciado do CTAT vem com marcação HTML (<br>, <b>) — o robô lê texto. */
function stripHtml(s) {
  return String(s ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(b|i|u|em|strong|span|div|p)[^>]*>/gi, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeEntities(s) {
  return String(s ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Texto direto de uma tag filha (primeira ocorrência em DFS). */
function textOf(node, tag) {
  if (!node) return null;
  const el = findFirst(node, tag);
  return el ? decodeEntities(el.text.trim()) : null;
}

/** Valor da tripla SAI: <Selection|Action|Input><value>…</value>. Escopo = o bloco dado. */
function saiValue(scope, tag) {
  if (!scope) return null;
  const holder = findFirst(scope, tag);
  if (!holder) return null;
  const v = findFirst(holder, "value");
  return v ? decodeEntities(v.text.trim()) : null;
}

// ───────────────────────── classificação de aresta ─────────────────────────

/** True se a aresta é uma misconception (ação errada). Ver GOTCHA no topo. */
export function isMisconceptionEdge(edge) {
  const at = canon(edge.actionType);
  if (/erro|incorrect|buggy|bug/.test(at)) return true;
  if (/correta|correct/.test(at)) return false;
  // Fallback (actionType ausente/estranho): buggy preenchido e sem success = erro.
  return !!edge.buggy && !edge.success;
}

// Sentinelas de erro MECÂNICO de interface (não-conceitual) — ver pré-registro §8.
// Nos tutores "mass production" 6.17 o especialista templatiza, em todo problema,
// dois bugs de INTERAÇÃO (não de fração): clicar no ponto-sentinela errado da reta
// (input "-1") e deixar um campo em branco (input "-"/""). O robô cego, raciocinando
// conceitualmente, não os reproduz. Marcá-los permite reportar um F1 CONCEITUAL ao
// lado do cru. v1 ciente-do-corpus (no 6.17, -1 nunca é fração válida); refinar com
// regra de domínio quando entrarem outras interfaces (pré-registrado).
const MECHANICAL_SENTINELS = new Set(["", "-", "-1"]);

/** True se a misconception é um artefato de interação com o widget, não um erro conceitual. */
export function isMechanicalMisconception(wrongAnswer) {
  return MECHANICAL_SENTINELS.has(canonAnswer(wrongAnswer));
}

// ───────────────────────── parser bruto ─────────────────────────

/**
 * parseBrd(xml) → objeto intermediário (NÃO é separado em envelopes; é a matéria-prima).
 * @returns {{ startState, statement, statementFields, nodes, edges, skills }}
 *   edge: { id, from, to, selection, action, input, hints[], buggy, success, actionType, isCorrect }
 *   skill: { ruleName, productionSet, label, hints[] }
 */
export function parseBrd(xml) {
  if (!xml || typeof xml !== "string") throw new Error("parseBrd: XML vazio");
  const root = parse(xml, { lowerCaseTagName: false, comment: false });
  const sg = findFirst(root, "stateGraph");
  if (!sg) throw new Error("parseBrd: <stateGraph> não encontrado (é um .brd do CTAT?)");

  const startState = sg.getAttribute("startStateNodeName") || null;

  // Enunciado: mensagens iniciais que ESCREVEM texto num campo de enunciado.
  //
  // 2026-08-21: antes daqui o casamento era literal, `Selection === "statement"`,
  // que é o nome usado no 6.17. Outros pacotes nomeiam o campo de outro jeito —
  // no 8.12 é `problemstatement` — e o parser devolvia enunciado NULO. O executor
  // então caía no `description` do `package.xml`, que é um RESUMO do problema e
  // não traz a pergunta. Medido na campanha piloto de 21/08: o agente respondeu
  // literalmente "o enunciado não fornece essa informação", e a cobertura do braço
  // despencou por falta de enunciado, não por incapacidade. O casamento agora é
  // por padrão (`/statement/`) combinado com uma ação de escrita de texto.
  // O mesmo campo pode ser escrito mais de uma vez no bloco inicial (uma versão e
  // depois uma correção). No tutor real o aluno vê a ÚLTIMA escrita, então é ela
  // que vale; concatenar todas duplicaria o enunciado.
  const porCampo = new Map();
  const startBlock = findFirst(sg, "startNodeMessages");
  if (startBlock) {
    for (const msg of findAll(startBlock, "message")) {
      const props = findFirst(msg, "properties");
      const sel = canon(saiValue(props, "Selection"));
      const act = canon(saiValue(props, "Action"));
      if (!/statement/.test(sel)) continue;
      if (act && !/update|settext|text/.test(act)) continue;
      const input = saiValue(props, "Input");
      if (input) porCampo.set(sel, stripHtml(input)); // última escrita vence
    }
  }
  // Exposto campo a campo: só quem conhece a interface (envelopes.js) sabe quais
  // desses campos o aluno realmente vê. No 8.12, por exemplo, `problemstatement`
  // está no HTML e `problemstatementparts` não — incluir o segundo entrega ao robô
  // um texto que ninguém lê na tela, e ainda duplicado.
  const statementFields = [...porCampo.entries()]
    .map(([campo, texto]) => ({ campo, texto }))
    .filter((f) => f.texto && !["-", "--", "n/a", "na"].includes(canon(f.texto)));
  const statement = statementFields.length
    ? statementFields.map((f) => f.texto).join("\n\n")
    : null;

  // Nós (estados).
  const nodes = findAll(sg, "node").map((n) => ({
    id: textOf(n, "uniqueID"),
    text: textOf(n, "text"),
    done: /true/i.test(n.getAttribute("doneState") || n.getAttribute("donestate") || ""),
  }));

  // Arestas (transições com a tripla SAI).
  const edges = findAll(sg, "edge").map((e) => {
    const al = findFirst(e, "actionLabel");
    const props = al ? findFirst(al, "properties") : null;
    const hints = al
      ? findAll(al, "hintMessage")
          .map((h) => decodeEntities(h.text.trim()))
          .filter(Boolean)
      : [];
    const edge = {
      id: textOf(al, "uniqueID"),
      from: textOf(e, "sourceID"),
      to: textOf(e, "destID"),
      selection: saiValue(props, "Selection"),
      action: saiValue(props, "Action"),
      input: saiValue(props, "Input") ?? "",
      hints,
      buggy: textOf(al, "buggyMessage") || "",
      success: textOf(al, "successMessage") || "",
      actionType: textOf(e, "actionType") || "",
      // 2026-08-23: o CTAT declara QUEM executa cada aresta. As de Actor "Tutor"
      // (showAnswer, writeFractionStep, montagem do widget da reta) não são ações
      // do aluno, e ainda assim entravam no caminho correto como se fossem passos
      // que o robô deveria reproduzir. Medido no 6.17: 72 de 192 arestas corretas
      // (37,5%) têm Actor diferente de Student, o que inflava o denominador do
      // Q3a em mais de um terço com passos que nenhum aluno executa.
      actor: (textOf(al, "Actor") || textOf(e, "Actor") || "").trim(),
    };
    edge.isCorrect = !isMisconceptionEdge(edge);
    return edge;
  });

  // KCs / skills (productionRule, bloco global).
  const skills = findAll(sg, "productionRule").map((p) => ({
    ruleName: textOf(p, "ruleName"),
    productionSet: textOf(p, "productionSet"),
    label: textOf(p, "label"),
    hints: findAll(p, "hintMessage")
      .map((h) => decodeEntities(h.text.trim()))
      .filter(Boolean),
  }));

  // 2026-12-12 (Emenda 6): duas coisas que o `.brd` declara e o parser nunca lia.
  //
  // (a) Todas as mensagens do estado inicial, não só as de enunciado. É nelas que
  //     o tutor esconde partes da tela (`addClass hidden`), e é isso que diz qual
  //     VARIANTE do problema o aluno enxerga quando o arquivo traz mais de uma.
  // (b) `<EdgesGroups>`: quais passos têm ordem obrigatória e quais não têm
  //     (ver ordem-aceita.js).
  const startMessages = startBlock
    ? findAll(startBlock, "message").map((msg) => {
        const props = findFirst(msg, "properties");
        return {
          selection: saiValue(props, "Selection"),
          action: saiValue(props, "Action"),
          input: saiValue(props, "Input") ?? "",
        };
      })
    : [];
  const grupos = lerGruposDeOrdem(sg);

  return { startState, statement, statementFields, nodes, edges, skills, startMessages, grupos };
}

/**
 * Árvore de `<EdgesGroups>`: { nome, ordenado, reentravel, filhos: [grupo | {aresta}] }.
 * Devolve `null` quando o arquivo não declara grupos (vale o padrão do CTAT: ordenado).
 */
function lerGruposDeOrdem(sg) {
  const raiz = findFirst(sg, "EdgesGroups");
  if (!raiz) return null;
  const falso = (v) => /^false$/i.test(String(v ?? "").trim());
  const ler = (el, nome) => ({
    nome,
    ordenado: !falso(el.getAttribute("ordered")),
    reentravel: !falso(el.getAttribute("reenterable")),
    filhos: (el.childNodes || [])
      .filter((c) => c.rawTagName === "group" || c.rawTagName === "link")
      .map((c) =>
        c.rawTagName === "link"
          ? { aresta: c.getAttribute("id") }
          : ler(c, c.getAttribute("name") || "")
      ),
  });
  return ler(raiz, "(topo)");
}

// ───────────────────────── o que o aluno vê em cada estado ─────────────────────────

/** +1 se a ação esconde o alvo, -1 se revela, 0 se não mexe na visibilidade. */
export function efeitoNaVisibilidade(action, input) {
  if (!/(^|\s)hidden(\s|$)/i.test(String(input ?? ""))) return 0;
  if (/^addclass$/i.test(action || "")) return 1;
  if (/^removeclass$/i.test(action || "")) return -1;
  return 0;
}

/**
 * O que está escondido em cada estado de uma sequência de arestas.
 *
 * 2026-12-12 (Emenda 6): a visibilidade não é só a do estado inicial. No 7.15 o
 * próprio tutor vai revelando linhas da tabela ao longo do caminho (133 arestas
 * `removeClass hidden` nos 11 problemas), e 45 passos do aluno agem em
 * componentes que começam escondidos e já foram revelados quando chega a vez
 * deles. Por isso o conjunto é recalculado aresta a aresta.
 *
 * @returns {{ emCadaEstado: Map<string, Set<string>>, noFim: Set<string> }}
 *   `emCadaEstado.get(estado)` = ids escondidos quando o aluno está naquele estado
 */
export function visibilidadeAoLongo(sequencia, { ocultos = null, contidos = null } = {}) {
  const atual = new Set(ocultos || []);
  const comOQueContem = (id) => [id, ...((contidos && contidos.get(id)) || [])];
  const emCadaEstado = new Map();
  for (const e of sequencia) {
    if (!emCadaEstado.has(e.from)) emCadaEstado.set(e.from, new Set(atual));
    const efeito = efeitoNaVisibilidade(e.action, e.input);
    if (!efeito) continue;
    for (const id of comOQueContem(String(e.selection ?? "").toLowerCase())) {
      if (efeito > 0) atual.add(id);
      else atual.delete(id);
    }
  }
  return { emCadaEstado, noFim: atual };
}

/**
 * A aresta é uma ação do TUTOR que muda o que está visível na tela? São as
 * barreiras de ordem-aceita.js. Além de `addClass`/`removeClass hidden`, conta o
 * `SetVisible` (no 6.17, antes de qualquer passo do aluno).
 */
export function mudaAVisibilidade(e) {
  if (!/^tutor/i.test(String(e.actor ?? "").trim())) return false;
  return efeitoNaVisibilidade(e.action, e.input) !== 0 || /^set_?visible$/i.test(e.action || "");
}

/** A aresta é uma ação do aluno sobre um componente que ele não vê naquele estado? */
function agSobreOculto(e, emCadaEstado) {
  const a = String(e.actor ?? "").trim();
  const doAluno = a === "" || /^student$/i.test(a);
  if (!doAluno) return false;
  const ocultosAli = emCadaEstado.get(e.from);
  return !!ocultosAli && ocultosAli.has(String(e.selection ?? "").toLowerCase());
}

// ───────────────────────── ordenação do caminho correto ─────────────────────────

/**
 * Caminho correto APLICÁVEL ao problema (Emenda 6, 2026-12-12).
 *
 * O defeito que isto conserta está na última linha de `orderCorrectPath`, logo
 * abaixo: "se algum ficou de fora (grafo ramificado), anexa na ordem do arquivo".
 * Num grafo com bifurcação, isso costura no fim do caminho as arestas do OUTRO
 * ramo, e a referência passa a ser uma sequência que nenhum aluno percorre.
 *
 * Medido no 6.18, onde cada `.brd` traz DUAS variantes do problema atrás de um
 * seletor (`shield` = `1frac` ou `tf`): a referência saía com 8,8 âncoras em
 * média, contra 4,0 do caminho de fato; o caminho CERTO da variante que o
 * problema pede tirava no máximo 43,3% em Q3a contra essa referência; e o
 * catálogo de erros (denominador do Q2) carregava os erros da variante que o
 * aluno não vê, com teto de 58,3%. Nos três pacotes fora do desenho (6.21, 8.11,
 * 6.05) o que se anexava eram as RESPOSTAS ALTERNATIVAS do mesmo passo ("40" e
 * "40%"), contadas como passos a mais.
 *
 * A regra, sem constante por pacote: numa bifurcação, o ramo aplicável é o ÚNICO
 * em que nenhum passo do aluno age sobre um componente que ele não vê naquele
 * momento (escondido no estado inicial e não revelado até ali). No 6.18 o
 * estado inicial esconde `line2_1` ou `line2_2`, nada os revela depois, e isso
 * decide 20 de 20 problemas (10 de cada variante). Quando a regra não decide
 * (nenhum ramo ou mais de um ramo compatível), segue-se a primeira aresta do
 * arquivo, como antes, e a bifurcação fica registrada como indeterminada. Em
 * nenhum caso se anexa o que ficou de fora.
 *
 * @param {object[]} correctEdges arestas corretas (parseBrd().edges filtradas)
 * @param {{ ocultos?: Set<string>|null, contidos?: Map<string, Set<string>>|null }} opts
 *   ids (minúsculos) dos componentes escondidos no estado inicial e quem está
 *   dentro de quem na tela; quem conhece a tela é `envelopes.js`
 * @returns {{ caminho:object[], bifurcacoes:object[], foraDoCaminho:number }}
 */
export function caminhoAplicavel(correctEdges, opts = {}) {
  const ocultos = opts.ocultos && opts.ocultos.size ? opts.ocultos : null;
  const contidos = opts.contidos || null;
  if (correctEdges.length <= 1) {
    return { caminho: correctEdges.slice(), bifurcacoes: [], foraDoCaminho: 0 };
  }
  const saidas = new Map();
  const dests = new Set();
  for (const e of correctEdges) {
    if (!saidas.has(e.from)) saidas.set(e.from, []);
    saidas.get(e.from).push(e);
    dests.add(e.to);
  }
  const primeira = correctEdges.find((e) => !dests.has(e.from));
  if (!primeira) return { caminho: correctEdges.slice(), bifurcacoes: [], foraDoCaminho: 0 };

  // O que vem depois de uma aresta, seguindo sempre a primeira saída: é o
  // suficiente para saber em que componentes aquele ramo faz o aluno agir.
  const continuacao = (aresta) => {
    const seq = [];
    const vistos = new Set();
    let cur = aresta;
    while (cur && !vistos.has(cur.id)) {
      vistos.add(cur.id);
      seq.push(cur);
      cur = (saidas.get(cur.to) || [])[0];
    }
    return seq;
  };
  // Um ramo serve se, seguindo-o a partir do que já foi percorrido, nenhum passo
  // do aluno cai num componente que ele não vê naquele momento.
  const compativel = (aresta, percorrido) => {
    const seq = [...percorrido, ...continuacao(aresta)];
    const { emCadaEstado } = visibilidadeAoLongo(seq, { ocultos, contidos });
    return !seq.slice(percorrido.length).some((e) => agSobreOculto(e, emCadaEstado));
  };

  const caminho = [];
  const bifurcacoes = [];
  const vistos = new Set();
  let estado = primeira.from;
  for (;;) {
    const opcoes = saidas.get(estado) || [];
    if (!opcoes.length) break;
    let escolhida = opcoes[0];
    if (opcoes.length > 1) {
      const compativeis = ocultos ? opcoes.filter((e) => compativel(e, caminho)) : [];
      const decidiu = compativeis.length === 1;
      if (decidiu) escolhida = compativeis[0];
      bifurcacoes.push({
        estado,
        opcoes: opcoes.map((e) => ({ aresta: e.id, selection: e.selection, input: e.input })),
        escolhida: escolhida.id,
        criterio: decidiu ? "visibilidade-inicial" : "primeira-do-arquivo",
        // Mesmo componente em todas as saídas e a regra não decidiu: são
        // respostas alternativas do mesmo passo, não variantes do problema.
        tipo: decidiu
          ? "variante"
          : new Set(opcoes.map((e) => e.selection)).size === 1
            ? "resposta-alternativa"
            : "indeterminada",
      });
    }
    if (vistos.has(escolhida.id)) break;
    vistos.add(escolhida.id);
    caminho.push(escolhida);
    estado = escolhida.to;
  }
  return { caminho, bifurcacoes, foraDoCaminho: correctEdges.length - caminho.length };
}

/**
 * Encadeia as arestas corretas pelo grafo (sourceID→destID); fallback = ordem do arquivo.
 *
 * LEGADO desde a Emenda 6 (2026-12-12). Continua aqui, intocado, porque é o que
 * produziu todos os números até a campanha de 24/08/2026 e porque os fluxos
 * antigos do 6.17 (author-from-ctat, materialize-dataset, run-ctat-eval) ainda o
 * usam; nos grafos sem bifurcação ele e `caminhoAplicavel` devolvem a mesma
 * sequência. O instrumento da validação passa `ramos: "aplicavel"`.
 */
function orderCorrectPath(correctEdges) {
  if (correctEdges.length <= 1) return correctEdges.slice();
  const bySource = new Map();
  const dests = new Set();
  for (const e of correctEdges) {
    if (!bySource.has(e.from)) bySource.set(e.from, e);
    dests.add(e.to);
  }
  // raiz = source que nunca é destino
  const root = correctEdges.find((e) => !dests.has(e.from));
  if (!root) return correctEdges.slice();
  const ordered = [];
  const seen = new Set();
  let cur = root;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    ordered.push(cur);
    cur = bySource.get(cur.to);
  }
  // se algum ficou de fora (grafo ramificado), anexa na ordem do arquivo
  for (const e of correctEdges) if (!seen.has(e.id)) ordered.push(e);
  return ordered;
}

// ───────────────────────── Envelope B (grafo do especialista, neutro) ─────────────────────────

/**
 * parseBrdToExpertNeutral(xml) → Envelope B no esquema NEUTRO (schema.js).
 * steps (arestas corretas, em ordem de caminho), misconceptions (arestas de erro;
 * wrongAnswer = Input = ÂNCORA), transitions (backbone correto START→…→GOAL).
 * Anexa `hints`/`skills` como metadados (o comparador ignora extras).
 */
export function parseBrdToExpertNeutral(xml, meta = {}, opts = {}) {
  const { statement, edges, skills, grupos } = parseBrd(xml);
  // 2026-12-12 (Emenda 6): com `ramos: "aplicavel"` a referência é o caminho que
  // o aluno DAQUELE problema percorre, e o catálogo de erros é o daquele ramo.
  // Sem a opção, tudo fica exatamente como era (é o que os fluxos antigos usam).
  const aplicavel = opts.ramos === "aplicavel";
  const corretas = edges.filter((e) => e.isCorrect);
  const tela = { ocultos: opts.ocultos, contidos: opts.contidos };
  const ramo = aplicavel ? caminhoAplicavel(corretas, tela) : null;
  const correct = ramo ? ramo.caminho : orderCorrectPath(corretas);
  // Dois tipos de erro que o aluno DESTE problema não tem como cometer, e que
  // por isso saem do catálogo de referência, contados:
  //   - o que sai de um estado fora do caminho aplicável (é de outro ramo);
  //   - o que age sobre um componente escondido naquele estado. No 6.18, nos dez
  //     problemas da variante `1frac`, o único erro conceitual catalogado é
  //     "marcar o ponto em `numline2`", a reta que a própria tela esconde nessa
  //     variante (e com o MESMO valor da resposta certa, que o compilador do
  //     robô rejeita por construção). Cobrá-lo dava Q2 = 0 garantido.
  const estadosDoCaminho = new Set(correct.map((e) => e.from));
  const todosOsErros = edges.filter((e) => !e.isCorrect);
  const { emCadaEstado } = aplicavel ? visibilidadeAoLongo(correct, tela) : { emCadaEstado: null };
  // GUARDA. O modelo de visibilidade só é usado para tirar alguma coisa se ele
  // for coerente com a demonstração: o especialista executou os passos do
  // caminho na tela viva, então nenhum deles pode cair num componente que o
  // modelo diz estar escondido. No 7.15 ele não é coerente (o HTML reaproveita
  // ids e põe a tabela inteira dentro de `row1_1`; 16 de 43 passos do aluno
  // sairiam como "escondidos"), e ali nada é excluído por visibilidade.
  const visibilidadeConfiavel = aplicavel && !correct.some((e) => agSobreOculto(e, emCadaEstado));
  const doRamo = aplicavel
    ? todosOsErros.filter((e) => estadosDoCaminho.has(e.from))
    : todosOsErros;
  const misc = visibilidadeConfiavel
    ? doRamo.filter((e) => !agSobreOculto(e, emCadaEstado))
    : doRamo;

  const steps = correct.map((e, i) => ({
    answer: e.input,
    kc: null,
    order: i + 1,
    actor: e.actor || "",
  }));

  // 2026-08-21 (auditoria D2/D3): ÂNCORA DE POSIÇÃO. Antes daqui, `stepKey` saía
  // `null` em TODA misconception do especialista e as dicas nem entravam no
  // esquema neutro — o que fazia Q3b pontuar ZERO justamente quando o robô
  // acertava (o mapa de estados nunca resolvia uma chave nula) e Q3c ficar preso
  // em 1,00. O `.brd` já tem a informação: toda aresta sai de um `sourceID`, e o
  // estado de origem de uma aresta CORRETA é o ponto do caminho em que aquele
  // passo é executado. Ancorar erro e dica nesse mesmo estado é o que torna
  // "erro no lugar certo" mensurável sem depender de ordem de arquivo.
  //
  // 2026-08-23: a chave sozinha NÃO identifica o estado. No 8.12 o valor "50"
  // aparece em quatro campos diferentes da mesma tela e "*" em seis; 88,6% dos
  // passos do especialista têm chave repetida, e 83,3% dos erros conceituais
  // estão ancorados justamente neles. Como `alinharPassos` devolvia um
  // Map<chave,chave>, o Map colapsava a chave repetida e Q3b acabava testando
  // IGUALDADE DE VALOR achando que testava posição. O `.brd` tem a posição: é o
  // índice do passo correto que sai daquele estado. Guardamos os dois, porque o
  // stepKey continua sendo usado para leitura humana e para compatibilidade.
  const stepKeyByNode = new Map();
  const stepIndexByNode = new Map();
  correct.forEach((e, i) => {
    const key = canonAnswer(e.input) || canon(e.selection) || `step#${i + 1}`;
    if (e.from != null && !stepKeyByNode.has(e.from)) {
      stepKeyByNode.set(e.from, key);
      stepIndexByNode.set(e.from, i);
    }
  });
  const keyOfState = (nodeId) => (nodeId != null ? (stepKeyByNode.get(nodeId) ?? null) : null);
  const indexOfState = (nodeId) => (nodeId != null ? (stepIndexByNode.get(nodeId) ?? null) : null);

  const misconceptions = misc.map((e) => ({
    wrongAnswer: e.input,
    stepKey: keyOfState(e.from),
    stepIndex: indexOfState(e.from),
    feedback: e.buggy,
    mechanical: isMechanicalMisconception(e.input),
  }));

  // Dicas do especialista ancoradas no MESMO estado dos passos. `level` preserva a
  // ordem da escada (dica 1 → dica N) para comparar progressividade, não só presença.
  const hints = [];
  for (const e of correct) {
    const key = keyOfState(e.from);
    const idx = indexOfState(e.from);
    e.hints.forEach((text, level) =>
      hints.push({ stepKey: key, stepIndex: idx, level: level + 1, text })
    );
  }

  // Backbone correto: START → s1 → … → sN → GOAL (role "correct"), como em normalizeEducaoff.
  const transitions = [];
  let prev = "START";
  for (const e of correct) {
    const key = canonAnswer(e.input) || canon(e.selection);
    transitions.push({ from: prev, to: key, role: "correct" });
    prev = key;
  }
  if (correct.length) transitions.push({ from: prev, to: "GOAL", role: "correct" });

  const neutral = normalizeNeutral(
    {
      meta: { source: "ctat", problem: statement, ...meta },
      steps,
      misconceptions,
      transitions,
      hints,
    },
    {}
  );
  // Metadados (fora do esquema; o comparador os ignora) — para inspeção/relatório.
  neutral.hintsPerCorrectStep = correct.map((e) => e.hints);
  neutral.skills = skills;
  if (aplicavel) {
    // A ordem que o tutor aceita viaja com o grafo (schema.js a preserva): é ela
    // que o Q3a por ordem aceita consulta. O índice é o do passo em `steps`.
    neutral.ordem = precedenciaDoCaminho(correct, grupos, {
      barreiras: correct.map((e, i) => (mudaAVisibilidade(e) ? i : -1)).filter((i) => i >= 0),
    });
    neutral.ramos = {
      modeloDeVisibilidade: !(opts.ocultos && opts.ocultos.size)
        ? "nada-escondido"
        : visibilidadeConfiavel
          ? "coerente"
          : "incoerente-com-a-demonstracao",
      bifurcacoes: ramo.bifurcacoes,
      arestasForaDoCaminho: ramo.foraDoCaminho,
      errosForaDoRamo: todosOsErros.length - doRamo.length,
      errosEmComponenteOculto: doRamo.length - misc.length,
    };
  }
  return neutral;
}

// ───────────────────────── Envelope A (entrada do robô — CEGO) ─────────────────────────

const ACTION_TYPE = [
  [/addpoint|set_?maximum|numberline|numline/i, "numberline"],
  [/updatetextfield|updatetextarea|update/i, "text"],
  [/buttonpressed|press|click/i, "button"],
  [/setvisible|visible|enable|disable/i, "control"],
];

function inferComponentType(actions, sampleInput) {
  for (const a of actions) {
    for (const [re, type] of ACTION_TYPE) {
      if (re.test(a)) {
        // refina text→numeric quando os inputs são numéricos
        if (type === "text" && /^-?\d+([./]\d+)?$/.test(String(sampleInput || "").trim())) {
          return "numeric";
        }
        return type;
      }
    }
  }
  return "text";
}

/** Deriva a resposta correta "principal" (o ponto na reta / fração), sem vazar o caminho. */
/**
 * A resposta correta do problema, na ordem de preferência declarada.
 *
 * 2026-08-23: a regra "primeira aresta cujo input é uma fração n/d" vinha em
 * SEGUNDO lugar, e no domínio 8.12 ela captura o FATOR DE ESCALA em vez da
 * resposta da pergunta. Medido: `correctAnswer` era um valor intermediário em
 * 19/19 casos do 8.12 ("animal shelter" recebia "2" quando as respostas são 152%
 * e 88%; "bands collection" recebia "7/4" e a tarefa fecha em 72). O Envelope A
 * entregava ao robô informação ATIVAMENTE ERRADA, e a barreira anti-contaminação
 * não pega isso porque ela só verifica informação a MAIS, nunca informação errada.
 *
 * A fração desce para depois do valor que FECHA a tarefa. O 6.17 não muda: lá
 * quem responde é a regra do `addPoint`, em 24/24 casos.
 */
function deriveCorrectAnswer(correctEdges) {
  const point = correctEdges.find((e) => /addpoint/i.test(e.action) && e.input);
  if (point) return point.input;
  // o último valor real do caminho: é ele que fecha a tarefa
  for (let i = correctEdges.length - 1; i >= 0; i--) {
    const e = correctEdges[i];
    if (/buttonpressed|press|click/i.test(e.action || "")) continue;
    const v = String(e.input ?? "").trim();
    if (v !== "" && !MECHANICAL_SENTINELS.has(canonAnswer(v))) return e.input;
  }
  const frac = correctEdges.find((e) => /^-?\d+\/\d+$/.test(String(e.input).trim()));
  if (frac) return frac.input;
  const nonEmpty = correctEdges.filter((e) => String(e.input).trim() !== "");
  return nonEmpty.length ? nonEmpty[nonEmpty.length - 1].input : null;
}

/**
 * parseBrdToRobotInput(xml,{html}) → Envelope A. SÓ interface + enunciado + resposta + KCs.
 * NUNCA inclui misconceptions, dicas, caminho correto nem arestas (anti-contaminação).
 */
export function parseBrdToRobotInput(xml, opts = {}) {
  const { startState, statement, edges: todas, skills } = parseBrd(xml);

  // 2026-12-12 (Emenda 6): com `ramos: "aplicavel"`, a tela entregue ao robô é a
  // do problema, não a soma das telas de todas as variantes do arquivo. No 6.18
  // o Envelope A listava 12 campos, os de `1frac` e os de `tf` juntos, e a regra
  // "um passo por campo" pedia então um passo para campos que o aluno daquele
  // problema nem vê. Ficam só as arestas (corretas e de erro) que saem de um
  // estado do caminho aplicável; a ordem de 1ª aparição no arquivo é mantida.
  const aplicavel = opts.ramos === "aplicavel";
  const tela = { ocultos: opts.ocultos, contidos: opts.contidos };
  const corretas = todas.filter((e) => e.isCorrect);
  const caminho = aplicavel ? caminhoAplicavel(corretas, tela).caminho : orderCorrectPath(corretas);
  const estadosDoCaminho = new Set(caminho.map((e) => e.from));
  // ...e, dessas, fora as ações do aluno sobre componente que ele não vê naquele
  // estado (no 6.18 `1frac`, o erro autorado na reta escondida `numline2`).
  const { emCadaEstado } = aplicavel ? visibilidadeAoLongo(caminho, tela) : { emCadaEstado: null };
  // mesma guarda do Envelope B: só vale se o modelo for coerente com a demonstração
  const visibilidadeConfiavel = aplicavel && !caminho.some((e) => agSobreOculto(e, emCadaEstado));
  const edges = aplicavel
    ? todas.filter(
        (e) =>
          estadosDoCaminho.has(e.from) && !(visibilidadeConfiavel && agSobreOculto(e, emCadaEstado))
      )
    : todas;

  // Componentes = Selections interativos distintos (na ordem de 1ª aparição).
  const order = [];
  const actionsBySel = new Map();
  for (const e of edges) {
    const sel = e.selection;
    if (!sel) continue;
    if (!actionsBySel.has(sel)) {
      actionsBySel.set(sel, new Set());
      order.push(sel);
    }
    if (e.action) actionsBySel.get(sel).add(e.action);
  }
  const inputBySel = new Map();
  for (const e of edges)
    if (e.selection && !inputBySel.has(e.selection)) inputBySel.set(e.selection, e.input);

  const components = order.map((sel) => ({
    id: sel,
    type: inferComponentType([...actionsBySel.get(sel)], inputBySel.get(sel)),
    label: sel,
  }));

  // 2026-08-23: ENCADEADO. Antes vinham as arestas na ordem do ARQUIVO, e a regra
  // "o valor que fecha a tarefa" precisa da ordem do CAMINHO. É o mesmo
  // `orderCorrectPath` que o Envelope B usa, então os dois lados falam da mesma
  // sequência.
  const correctAnswer = deriveCorrectAnswer(caminho);

  return {
    id: opts.id || startState || "ctat",
    problem: statement,
    profile: opts.profile || "reader",
    difficulty: opts.difficulty || "medium",
    correctAnswer,
    knowledgeComponents: skills
      .filter((s) => s.ruleName)
      .map((s) => ({ id: s.ruleName, name: s.label || s.ruleName })),
    components,
  };
}

// ───────────────────────── verificação da separação (anti-contaminação) ─────────────────────────

// Chaves PROIBIDAS no Envelope A (match EXATO, case-insensitive — não por substring, senão
// "knowledgeComponents" casaria "edge"). São os campos do Envelope B que não podem vazar.
const FORBIDDEN_IN_A = new Set([
  "misconception",
  "misconceptions",
  "wronganswer",
  "wronganswers",
  "hint",
  "hints",
  "hintmessage",
  "hintspercorrectstep",
  "buggy",
  "buggymessage",
  "transition",
  "transitions",
  "edge",
  "edges",
  "steps",
  "correctpath",
  "success",
  "successmessage",
  "feedback",
]);

/** Varre o Envelope A e devolve as chaves proibidas encontradas (deve ser []). */
export function findLeaksInRobotInput(envelopeA) {
  const leaks = [];
  const walk = (obj, path) => {
    if (obj == null || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_IN_A.has(k.toLowerCase())) leaks.push(`${path}${k}`);
      walk(v, `${path}${k}.`);
    }
  };
  walk(envelopeA, "");
  return leaks;
}

// ───────────────────────── CLI ─────────────────────────

async function main() {
  const fs = await import("node:fs");
  const file = process.argv[2];
  if (!file) {
    console.error("uso: node evaluation/parse-ctat-brd.js <caminho-do-expert.brd>");
    process.exit(1);
  }
  const xml = fs.readFileSync(file, "utf8");
  const A = parseBrdToRobotInput(xml);
  const B = parseBrdToExpertNeutral(xml);
  const leaks = findLeaksInRobotInput(A);

  const line = "─".repeat(70);
  console.log(`\n${line}\nENVELOPE A — entrada do robô (CEGO)\n${line}`);
  console.log(`problema     : ${A.problem}`);
  console.log(`resposta     : ${A.correctAnswer}`);
  console.log(
    `KCs (${A.knowledgeComponents.length})      : ${A.knowledgeComponents.map((k) => k.id).join(", ")}`
  );
  console.log(`componentes  : ${A.components.map((c) => `${c.id}(${c.type})`).join(", ")}`);

  console.log(`\n${line}\nENVELOPE B — grafo do especialista (neutro)\n${line}`);
  console.log(
    `passos corretos : ${B.steps.length}  →  [${B.steps.map((s) => s.answer || "·").join(", ")}]`
  );
  console.log(
    `misconceptions  : ${B.misconceptions.length}  →  wrongAnswers [${B.misconceptions
      .map((m) => m.wrongAnswer || "·")
      .join(", ")}]`
  );
  console.log(`transições      : ${B.transitions.length} (backbone correto)`);
  console.log(
    `skills/KCs      : ${B.skills.length}  ·  dicas por passo: [${B.hintsPerCorrectStep.map((h) => h.length).join(", ")}]`
  );

  console.log(`\n${line}\nVERIFICAÇÃO ANTI-CONTAMINAÇÃO\n${line}`);
  if (leaks.length === 0) {
    console.log("✅ Envelope A NÃO contém misconceptions/dicas/arestas/caminho. Separação OK.");
  } else {
    console.log(`❌ VAZAMENTO no Envelope A: ${leaks.join(", ")}`);
    process.exitCode = 2;
  }
  console.log("");
}

import { fileURLToPath } from "node:url";
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
