/**
 * src/envelopes.js — carrega um domínio e monta os dois envelopes por problema.
 *
 * Por que este arquivo existe: o adaptador original (`parseBrdToRobotInput`) foi
 * escrito para o 6.17 e só para ele. A auditoria de 21/08/2026 aplicou-o aos 54
 * pacotes do MathTutor e encontrou dois modos de falha silenciosa:
 *
 *   ENUNCIADO — o 6.17 grava o enunciado dentro do `.brd`, em `startNodeMessages`.
 *   A maioria dos pacotes não grava; o enunciado vive no atributo `description`
 *   do `package.xml`. Sem fallback, o Envelope A saía com `problem: null` e o
 *   robô recebia um enunciado vazio, sem erro nenhum aparecendo.
 *
 *   RESPOSTA CORRETA — a heurística procura o ponto marcado na reta numérica.
 *   Em vários pacotes ela devolve `-1`, que no CTAT é o sentinela de "nenhum
 *   ponto marcado", não uma resposta. Um `-1` passa por qualquer teste "é
 *   numérico?" e contamina Q4 (anti-revelação) e Q5 (distratores) sem avisar.
 *
 * Aqui as duas coisas são resolvidas com origem DECLARADA: cada envelope carrega
 * de onde veio o enunciado e a resposta, e um problema cujo dado não pode ser
 * obtido é marcado inutilizável em vez de seguir com valor lixo.
 */

import fs from "node:fs";
import path from "node:path";
import { parse } from "node-html-parser";
import {
  parseBrd,
  parseBrdToRobotInput,
  parseBrdToExpertNeutral,
  caminhoAplicavel,
  findLeaksInRobotInput,
  isMechanicalMisconception,
} from "../../parse-ctat-brd.js";
import { canonAnswer } from "../../schema.js";

/** Valores que o CTAT usa como "sem resposta", nunca como resposta. */
const SENTINELAS = new Set(["", "-", "-1", "na", "n/a", "hidden", "true", "false"]);

const inutilizavel = (v) => {
  const s = String(v ?? "").trim();
  return (
    SENTINELAS.has(s.toLowerCase()) ||
    /^\{/.test(s) ||
    /\.(png|jpg|gif|svg)$/i.test(s) ||
    /%\([^)]*\)%/.test(s)
  );
};

/**
 * Ids de campo presentes na interface do aluno. É o critério objetivo para
 * decidir quais campos de enunciado o robô pode ver: se o campo não é renderizado,
 * o aluno não o lê, e dá-lo ao robô é vantagem que o humano não tinha.
 */
export function camposDaInterface(domainDir) {
  const htmlDir = path.join(domainDir, "HTML");
  if (!fs.existsSync(htmlDir)) return null; // sem HTML no pacote: não filtra
  const ids = new Set();
  for (const f of fs.readdirSync(htmlDir).filter((x) => /\.html?$/i.test(x))) {
    const html = fs.readFileSync(path.join(htmlDir, f), "utf8");
    for (const m of html.matchAll(/\b(?:id|name)="([^"]+)"/g)) ids.add(m[1].toLowerCase());
  }
  return ids;
}

/**
 * Semântica dos componentes, lida da INTERFACE DO ALUNO.
 *
 * 2026-08-22: medido que o robô produz ~8 estados onde o especialista produz 13,
 * e que a diferença é quase toda de estados de MECÂNICA DE INTERFACE: escolher a
 * operação num menu suspenso, marcar o sentinela de "nada preenchido". O robô não
 * os produz porque o Envelope A entregava só identificadores opacos
 * (`part1operatornumpulldownmenu`), sem dizer que aquilo é um seletor com as
 * opções `*` e `/`.
 *
 * A informação está no HTML que o aluno vê — `class="CTATComboBox"` com
 * `data-ctat-labels="--,*,/"` — então dá-la ao robô não vaza nada do Envelope B:
 * é literalmente a tela. Sem isso, estávamos exigindo que ele adivinhasse a
 * existência de um campo cuja natureza ninguém tinha contado.
 */
export function semanticaDosComponentes(domainDir) {
  const htmlDir = path.join(domainDir, "HTML");
  if (!fs.existsSync(htmlDir)) return { porId: new Map(), opcoesDeMenu: [] };
  const porId = new Map();
  const opcoesDeMenu = new Set();

  const TIPOS = [
    [/CTATComboBox/i, "menu-suspenso"],
    [/CTATDoneButton/i, "botao-concluir"],
    [/CTATHintButton/i, "botao-dica"],
    [/CTATTextInput/i, "campo-de-texto"],
    [/CTATTextField/i, "texto-exibido"],
    [/CTATNumberLine/i, "reta-numerica"],
    [/CTATButton/i, "botao"],
  ];

  for (const f of fs.readdirSync(htmlDir).filter((x) => /\.html?$/i.test(x))) {
    const html = fs.readFileSync(path.join(htmlDir, f), "utf8");
    for (const m of html.matchAll(/<[a-z]+\b([^>]*class="[^"]*CTAT[^"]*"[^>]*)>/gi)) {
      const attrs = m[1];
      const classe = (attrs.match(/class="([^"]*)"/) || [])[1] || "";
      const tipo = (TIPOS.find(([re]) => re.test(classe)) || [null, "componente"])[1];
      const rotulos = (attrs.match(/data-ctat-labels="([^"]*)"/) || [])[1];
      const opcoes = rotulos
        ? rotulos
            .split(",")
            .map((x) => x.trim())
            .filter((x) => x && x !== "--")
        : null;
      if (tipo === "menu-suspenso" && opcoes) opcoes.forEach((o) => opcoesDeMenu.add(o));
      const id = (attrs.match(/\bid="([^"]+)"/) || [])[1];
      if (id) porId.set(id.toLowerCase(), { tipo, opcoes });
    }
  }
  return { porId, opcoesDeMenu: [...opcoesDeMenu] };
}

/**
 * Quem está DENTRO de quem na tela do aluno: id → ids dos elementos contidos,
 * mais os ids que o próprio HTML já traz com a classe `hidden`.
 *
 * 2026-12-12 (Emenda 6): o tutor esconde partes da tela no estado inicial
 * agindo sobre CONTÊINERES (`line2_2 addClass hidden`), e os passos do aluno
 * agem sobre os COMPONENTES que moram neles (`numline2_noLabel`). Sem esta
 * hierarquia não dá para saber que um componente está escondido.
 */
const hierarquias = new Map();
export function hierarquiaDaInterface(domainDir) {
  if (hierarquias.has(domainDir)) return hierarquias.get(domainDir);
  const contidos = new Map();
  const ocultosNoHtml = new Set();
  const htmlDir = path.join(domainDir, "HTML");
  if (fs.existsSync(htmlDir)) {
    for (const f of fs.readdirSync(htmlDir).filter((x) => /\.html?$/i.test(x))) {
      const root = parse(fs.readFileSync(path.join(htmlDir, f), "utf8"));
      for (const el of root.querySelectorAll("[id]")) {
        const id = String(el.getAttribute("id")).toLowerCase();
        const dentro = el
          .querySelectorAll("[id]")
          .map((d) => String(d.getAttribute("id")).toLowerCase());
        contidos.set(id, new Set([...(contidos.get(id) || []), ...dentro]));
        if (/(^|\s)hidden(\s|$)/i.test(el.getAttribute("class") || "")) ocultosNoHtml.add(id);
      }
    }
  }
  const h = { contidos, ocultosNoHtml };
  hierarquias.set(domainDir, h);
  return h;
}

/**
 * Componentes que o aluno NÃO vê quando o problema abre: o que o HTML já traz
 * escondido, mais o que as mensagens do estado inicial escondem, menos o que
 * elas revelam, sempre arrastando junto tudo que está dentro do contêiner.
 *
 * Só as duas ações que o corpus usa para isso são interpretadas (`addClass` e
 * `removeClass` com `hidden`: 153 e 43 ocorrências nos nove pacotes). Qualquer
 * outra forma de esconder não é adivinhada.
 */
export function componentesOcultosNoInicio(startMessages = [], domainDir = null) {
  const { contidos, ocultosNoHtml } = domainDir
    ? hierarquiaDaInterface(domainDir)
    : { contidos: new Map(), ocultosNoHtml: new Set() };
  const comOQueContem = (id) => [id, ...(contidos.get(id) || [])];
  const ocultos = new Set();
  for (const id of ocultosNoHtml) for (const x of comOQueContem(id)) ocultos.add(x);
  for (const m of startMessages) {
    const alvo = String(m.selection ?? "").toLowerCase();
    if (!alvo || !/(^|\s)hidden(\s|$)/i.test(String(m.input ?? ""))) continue;
    if (/^addclass$/i.test(m.action || "")) for (const x of comOQueContem(alvo)) ocultos.add(x);
    else if (/^removeclass$/i.test(m.action || ""))
      for (const x of comOQueContem(alvo)) ocultos.delete(x);
  }
  return ocultos;
}

/** Nome do campo em linguagem de gente, a partir do id do CTAT. */
export function descreverCampo(id) {
  const partes = [];
  const s = String(id).toLowerCase();
  if (/^total/.test(s)) partes.push("do total");
  else if (/^part1/.test(s)) partes.push("da parte 1");
  else if (/^part2/.test(s)) partes.push("da parte 2");
  if (/orignum/.test(s)) partes.unshift("numerador original");
  else if (/origdenom/.test(s)) partes.unshift("denominador original");
  else if (/numscalefactor/.test(s)) partes.unshift("fator de escala do numerador");
  else if (/denomscalefactor/.test(s)) partes.unshift("fator de escala do denominador");
  else if (/percentnum/.test(s)) partes.unshift("numerador da porcentagem");
  else if (/percent/.test(s)) partes.unshift("porcentagem");
  else if (/operatornum/.test(s)) partes.unshift("operação do numerador");
  else if (/operatordenom/.test(s)) partes.unshift("operação do denominador");
  else if (/^f1$/.test(s)) partes.unshift("numerador da fração");
  else if (/^f2$/.test(s)) partes.unshift("denominador da fração");
  else if (/denom/.test(s)) partes.unshift("número de divisões");
  else if (/numline/.test(s)) partes.unshift("reta numérica");
  else if (/^done$/.test(s)) partes.unshift("botão de concluir");
  return partes.length ? partes.join(" ") : null;
}

/** Lê o `package.xml`, se houver, e indexa por arquivo `.brd`. */
export function lerManifesto(domainDir) {
  const p = path.join(domainDir, "package.xml");
  if (!fs.existsSync(p)) return { pacote: null, porArquivo: new Map() };
  const root = parse(fs.readFileSync(p, "utf8"), { lowerCaseTagName: false, comment: false });
  const pkgEl = root.querySelector("Package") || root.querySelector("package");
  const problemas = [];
  (function walk(n) {
    for (const c of n.childNodes || []) {
      const f =
        c.rawTagName === "Problem" &&
        (c.getAttribute("model_file") || c.getAttribute("problem_file"));
      if (f) problemas.push(c);
      walk(c);
    }
  })(root);

  const porArquivo = new Map();
  for (const el of problemas) {
    const arquivo = path.basename(
      el.getAttribute("model_file") || el.getAttribute("problem_file") || ""
    );
    const skills = [];
    (function walk(n) {
      for (const c of n.childNodes || []) {
        if (c.rawTagName === "Skill")
          skills.push({ id: c.getAttribute("name"), categoria: c.getAttribute("category") });
        walk(c);
      }
    })(el);
    porArquivo.set(arquivo, {
      nome: el.getAttribute("name") || arquivo,
      titulo: el.getAttribute("label") || "",
      enunciado: (el.getAttribute("description") || "").trim(),
      interface: el.getAttribute("student_interface") || "",
      skills,
    });
  }
  return {
    pacote: pkgEl
      ? {
          nome: pkgEl.getAttribute("name"),
          rotulo: pkgEl.getAttribute("label"),
          descricao: pkgEl.getAttribute("description"),
        }
      : null,
    porArquivo,
  };
}

/**
 * Descobre os problemas de um domínio. Suporta os dois layouts do corpus:
 * pasta por problema com `expert.brd` (como o 6.17 histórico) e `FinalBRDs/`
 * com o `package.xml` do pacote CTAT original.
 */
export function listarProblemas(domainDir) {
  const { pacote, porArquivo } = lerManifesto(domainDir);
  const campos = camposDaInterface(domainDir);
  const semantica = semanticaDosComponentes(domainDir);
  const casos = [];

  for (const d of fs.readdirSync(domainDir, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith("_")) continue;
    if (["FinalBRDs", "HTML", "Assets", "MassProduction"].includes(d.name)) continue;
    const brd = path.join(domainDir, d.name, "expert.brd");
    if (fs.existsSync(brd))
      casos.push({
        caso: d.name,
        brdPath: brd,
        manifesto: porArquivo.get("expert.brd") || null,
        camposDaInterface: campos,
        semantica,
      });
  }

  const fb = path.join(domainDir, "FinalBRDs");
  if (fs.existsSync(fb)) {
    for (const f of fs
      .readdirSync(fb)
      .filter((x) => x.endsWith(".brd"))
      .sort()) {
      casos.push({
        caso: f.replace(/\.brd$/, ""),
        brdPath: path.join(fb, f),
        manifesto: porArquivo.get(f) || null,
        camposDaInterface: campos,
        semantica,
      });
    }
  }
  return { pacote, casos: casos.sort((a, b) => a.caso.localeCompare(b.caso)) };
}

/**
 * Regra de resposta correta, declarada e testável.
 *
 * 1. o valor derivado pelo parser (ponto na reta / fração), se for utilizável;
 * 2. senão, o ÚLTIMO input de aresta correta que não seja sentinela nem clique
 *    de botão (o valor que fecha a tarefa);
 * 3. senão, marca `utilizavel: false` — o problema não entra em Q4 nem em Q5,
 *    e o motivo fica registrado. Nunca devolve `-1` fingindo ser resposta.
 */
export function derivarResposta(bruto) {
  const doParser = String(bruto.correctAnswerParser ?? "").trim();
  if (!inutilizavel(doParser)) return { valor: doParser, fonte: "parser", utilizavel: true };

  const corretas = (bruto.edges || []).filter((e) => e.isCorrect);
  for (let i = corretas.length - 1; i >= 0; i--) {
    const e = corretas[i];
    if (/buttonpressed|press|click/i.test(e.action || "")) continue;
    const v = String(e.input ?? "").trim();
    if (!inutilizavel(v)) return { valor: v, fonte: "ultima-aresta-correta", utilizavel: true };
  }
  return { valor: null, fonte: "nenhuma", utilizavel: false };
}

/**
 * Monta Envelope A (o que o robô vê) e Envelope B (só comparação) para um `.brd`.
 * A separação é verificada aqui mesmo: se qualquer campo do B aparecer no A, a
 * função LANÇA. Anti-contaminação não é aviso, é barreira.
 */
export function construirEnvelopes(brdPath, manifesto = null, opts = {}) {
  const xml = fs.readFileSync(brdPath, "utf8");
  const bruto = parseBrd(xml);

  // 2026-12-12 (Emenda 6): a referência é o caminho que o aluno DAQUELE problema
  // percorre (ramo aplicável), com a ordem que o tutor aceita viajando junto.
  // `referencia: "legada"` reproduz a referência de antes da emenda, bifurcações
  // anexadas inclusive, e existe só para reanálise lado a lado de campanhas já
  // gravadas; nenhuma campanha nova deve usá-la.
  const legada = opts.referencia === "legada";
  // O domínio é a pasta dois níveis acima do `.brd` nos dois layouts do corpus
  // (`<domínio>/FinalBRDs/x.brd` e `<domínio>/<caso>/expert.brd`).
  const dominioDir = opts.dominioDir || path.dirname(path.dirname(brdPath));
  const ocultos = legada ? null : componentesOcultosNoInicio(bruto.startMessages, dominioDir);
  const contidos = legada ? null : hierarquiaDaInterface(dominioDir).contidos;
  const ramo = legada ? {} : { ramos: "aplicavel", ocultos, contidos };
  const A = parseBrdToRobotInput(xml, { id: opts.caso, ...ramo });
  const B = parseBrdToExpertNeutral(xml, {}, ramo);

  // ── enunciado: `.brd` primeiro, manifesto como fallback declarado ──────────
  //
  // 2026-08-21 (campanha piloto): o fallback para o `description` do manifesto
  // estava sendo usado onde o `.brd` TINHA o enunciado, só que sob outro nome de
  // campo. E o `description` é um resumo sem a pergunta: o agente respondeu
  // literalmente "o enunciado não fornece essa informação". Agora o `.brd` é lido
  // campo a campo e filtrado pelos ids que existem na interface do aluno.
  const campos = opts.camposDaInterface ?? null;
  const visiveis = (bruto.statementFields || []).filter(
    (f) => !campos || campos.has(String(f.campo).toLowerCase())
  );
  const doBrd = (
    visiveis.length ? visiveis.map((f) => f.texto).join("\n\n") : bruto.statement || ""
  ).trim();
  const doManifesto = (manifesto?.enunciado || "").trim();
  const enunciado = doBrd || doManifesto;
  const fonteEnunciado = doBrd
    ? visiveis.length
      ? `brd:${visiveis.map((f) => f.campo).join("+")}`
      : "brd"
    : doManifesto
      ? "package.xml"
      : "nenhuma";

  const respostaPreliminar = derivarResposta({
    correctAnswerParser: A.correctAnswer,
    // a regra 2 ("o último valor de aresta correta") olha o caminho do problema,
    // não as arestas de outro ramo do arquivo
    edges: legada
      ? bruto.edges
      : caminhoAplicavel(
          bruto.edges.filter((e) => e.isCorrect),
          { ocultos, contidos }
        ).caminho,
  });
  // NÃO existe guarda anti-vazamento sobre o enunciado, e a ausência é deliberada.
  // Uma primeira versão deste arquivo lançava quando a resposta aparecia no texto,
  // e barrou o primeiro problema testado ("animal shelter", resposta 2, enunciado
  // com "Part 2)"). O erro era do critério: o enunciado é exatamente o que o aluno
  // vê, então por definição ele não pode vazar nada que o autor humano também não
  // tivesse. A separação A/B protege o GRAFO do especialista, não o texto do
  // problema. Fica só o registro, para inspeção.
  const respostaNoEnunciado =
    respostaPreliminar.utilizavel && enunciadoRevela(enunciado, respostaPreliminar.valor);

  // ── resposta correta ──────────────────────────────────────────────────────
  const resposta = respostaPreliminar;

  // ── KCs: o manifesto é mais rico (tem categoria) que o productionRule ─────
  const kcsManifesto = (manifesto?.skills || [])
    .filter((s) => s.id)
    .map((s) => ({ id: s.id, name: s.id, categoria: s.categoria || null }));
  const knowledgeComponents = kcsManifesto.length ? kcsManifesto : A.knowledgeComponents;

  // Componentes com SEMÂNTICA: tipo lido do HTML do aluno, opções do menu quando
  // houver, e um nome legível derivado do id. Tudo do lado A, nada do lado B.
  const sem = opts.semantica || { porId: new Map(), opcoesDeMenu: [] };
  const components = A.components.map((c) => {
    const daTela = sem.porId.get(String(c.id).toLowerCase());
    const ehMenu = daTela?.tipo === "menu-suspenso" || /pulldown|menu|combo|operator/i.test(c.id);
    return {
      id: c.id,
      type: c.type,
      label: c.label,
      tipo: daTela?.tipo || (ehMenu ? "menu-suspenso" : null),
      descricao: descreverCampo(c.id),
      opcoes: daTela?.opcoes || (ehMenu && sem.opcoesDeMenu.length ? sem.opcoesDeMenu : null),
    };
  });

  const envelopeA = {
    id: opts.caso || A.id,
    problem: enunciado || null,
    profile: opts.profile || "reader",
    difficulty: opts.difficulty || "medium",
    correctAnswer: resposta.valor,
    knowledgeComponents,
    components,
  };

  const vazamentos = findLeaksInRobotInput(envelopeA);
  if (vazamentos.length) {
    throw new Error(`Envelope A contaminado em ${brdPath}: ${vazamentos.join(", ")}`);
  }

  const conceituais = B.misconceptions.filter((m) => !m.mechanical);
  const R = new Set(conceituais.map((m) => canonAnswer(m.wrongAnswer)).filter(Boolean));

  return {
    A: envelopeA,
    B,
    usabilidade: {
      enunciado: !!enunciado,
      enunciadoComNumero: carregaDado(enunciado),
      fonteEnunciado,
      respostaUtilizavel: resposta.utilizavel,
      fonteResposta: resposta.fonte,
      respostaAparecerNoEnunciado: respostaNoEnunciado,
      // Sem erro conceitual de referência não há cobertura a medir neste problema.
      temReferenciaDeErro: R.size > 0,
      errosConceituaisDistintos: R.size,
      errosMecanicos: B.misconceptions.filter((m) => m.mechanical).length,
      dicasDoEspecialista: B.hints.length,
      apto: !!enunciado && resposta.utilizavel && R.size > 0,
      // Emenda 6: como a referência foi montada, para o relatório poder dizer.
      referencia: legada ? "legada" : "emenda-6",
      bifurcacoes: (B.ramos?.bifurcacoes || []).map((b) => ({
        tipo: b.tipo,
        criterio: b.criterio,
        opcoes: b.opcoes.length,
      })),
      arestasForaDoCaminho: B.ramos?.arestasForaDoCaminho ?? null,
      errosForaDoRamo: B.ramos?.errosForaDoRamo ?? null,
      errosEmComponenteOculto: B.ramos?.errosEmComponenteOculto ?? null,
      ordemDeclarada: B.ordem?.declarada ?? null,
      ordemLivre: B.ordem?.livre ?? null,
      gruposNaoReentraveis: B.ordem?.naoReentraveis ?? null,
      barreirasDeVisibilidade: B.ordem?.barreiras ?? null,
      modeloDeVisibilidade: B.ramos?.modeloDeVisibilidade ?? null,
    },
    proveniencia: {
      arquivo: path.basename(brdPath),
      titulo: manifesto?.titulo || null,
      interface: manifesto?.interface || null,
      sha256: opts.sha256 || null,
      vazamentos: 0,
    },
  };
}

/**
 * O enunciado carrega o DADO do problema?
 *
 * A primeira versão testava só `/\d/`, e reprovou três enunciados perfeitamente
 * bons do 6.17 em que os números estão por extenso: "Quatro em cada cinco
 * dentistas", "oito pedaços", "meia colher de chá". Número escrito por extenso é
 * dado igual. O critério existe para pegar o caso real de enunciado que não
 * carrega dado nenhum porque a informação está na FIGURA (o 6.34, por exemplo,
 * onde o texto inteiro é "Similar triangles WBG and NVQ") — não para reprovar
 * português.
 */
const NUMERO_POR_EXTENSO =
  /\b(um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|mil|meia|meio|metade|dobro|triplo|d[uú]zia|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|half|twice|hundred|thousand)\b/i;

export function carregaDado(texto) {
  const t = String(texto ?? "");
  return (
    /\d/.test(t) || NUMERO_POR_EXTENSO.test(t.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))
  );
}

/** A resposta aparece no enunciado como valor isolado? (mesma fronteira do Q4) */
function enunciadoRevela(texto, valor) {
  const alvo = String(valor ?? "").trim();
  if (!alvo || !texto) return false;
  const esc = alvo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w/.])${esc}(?![\\w/])`).test(texto);
}

export { isMechanicalMisconception };
