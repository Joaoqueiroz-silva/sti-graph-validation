/**
 * src/restricoes-de-tela.js — traduz a INTERFACE DO ALUNO em restrições estruturais.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * POR QUE ESTE ARQUIVO EXISTE
 * ─────────────────────────────────────────────────────────────────────────────
 * Os agentes que autoram o grafo são CEGOS: não recebem imagem. Até 26/08/2026 o
 * que eles recebiam sobre a tela era uma lista de identificadores opacos, com um
 * tipo grosseiro e um nome legível derivado por convenção de nomenclatura.
 *
 * Medido na campanha de 24/08: com essa descrição pobre o robô preenche o campo
 * certo com o valor errado em boa parte da tela (acerto campo a campo entre 7,2%
 * e 63,5% conforme o pacote), e a régua não consegue nem dizer em que passo o
 * erro dele foi ancorado, porque a ordem que entregamos não é a ordem da tela.
 *
 * A hipótese que este módulo implementa, e que veio da orientação acadêmica de
 * 26/08/2026: se a DESCRIÇÃO da tela for boa o bastante, o agente cego consegue
 * autorar como se enxergasse. Descrever melhor significa dizer, por campo:
 *   - que tipo de dado aquele campo aceita e em que formato;
 *   - em que ordem os campos são preenchidos, e qual depende de qual;
 *   - como eles se agrupam.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A REGRA DE PROVENIÊNCIA, QUE É O CORAÇÃO DESTE ARQUIVO
 * ─────────────────────────────────────────────────────────────────────────────
 * A ÚNICA fonte permitida é o HTML que o aluno renderiza. Nada aqui pode vir do
 * `.brd` (que é o grafo do especialista) nem do `package.xml` (que é o manifesto
 * autorado por ele).
 *
 * Isso não é escrúpulo: a auditoria de 26/08 mostrou que um "agente-papagaio" que
 * só ecoa literais impressos na tela do 8.12 tira 53,7% na métrica primária de
 * cobertura, batendo TODOS os agentes reais. Informação de tela, mal escolhida,
 * é gabarito com outro nome.
 *
 * Por isso TODO campo emitido carrega `evidencia.fonte`, um valor de vocabulário
 * fechado dizendo de qual construção do HTML ele saiu, e `evidencia.trecho`, com
 * o texto literal. Um revisor pode derrubar qualquer inferência sem ler código:
 * basta filtrar por fonte.
 *
 * Ordem de força da evidência, da mais forte para a mais fraca:
 *   1. atributo-ctat        o autor da interface DECLAROU (tabindex, min, max,
 *                           data-ctat-labels, data-ctat-ctrl-denominator...)
 *   2. classe-ctat          o tipo do widget determina o espaço de resposta
 *   3. estrutura-tabela     linha, célula, separador "=" impresso, empilhamento <hr>
 *   4. cabecalho-de-coluna  o rótulo que o aluno lê no topo da coluna
 *   5. convencao-de-id      inferência pelo nome do identificador  ← a mais fraca
 *
 * O que este arquivo DELIBERADAMENTE NÃO faz: não olha as respostas do
 * especialista para inferir faixa de valor. Um campo de porcentagem não vira
 * "0 a 100" porque nenhum elemento da tela diz isso, e no corpus real aparecem
 * 152% e 270%. Faixa só é emitida quando o HTML a declara (`min`/`max` de um
 * CTATNumericStepper, por exemplo).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * COMO A ORDEM DE PREENCHIMENTO É DERIVADA
 * ─────────────────────────────────────────────────────────────────────────────
 * Em ordem de prioridade:
 *
 *   (1) `tabindex`. É a ordem de tabulação que o autor da interface escreveu no
 *       HTML. Existe em 7.15, 6.27 e 7.12. É a evidência mais forte possível:
 *       não é inferência nossa, é declaração dele.
 *
 *   (2) Grafo de dependência, ordenado topologicamente e desempatado pela posição
 *       no documento. As dependências vêm de construções explícitas:
 *         - `data-ctat-ctrl-denominator="X"`  → este campo depende de X
 *         - `data-ctat-target="X"` num botão  → o botão depende de X
 *         - célula à direita de um "=" impresso depende das células à esquerda
 *         - coluna à direita, na mesma linha de tabela, depende das anteriores
 *
 *   (3) Posição no documento, quando não há nem tabindex nem dependência.
 *
 * A saída NÃO é uma fila rígida. É uma lista de NÍVEIS: tudo que está no mesmo
 * nível pode ser preenchido em qualquer ordem entre si, e nenhum campo do nível
 * N+1 pode ser preenchido antes de o nível N estar completo. Isso atende ao
 * pedido de "impedir que o agente pule etapas" sem inventar restrição onde a
 * tela não impõe nenhuma. Forçar fila linear onde a tela permite escolha seria
 * ditar o caminho de solução, que é justamente o que não pode ser entregue.
 *
 * @see docs/PRE-REGISTRO-VALIDACAO-GRAFOS.md  Emenda 5
 * @see RESULTADOS-2026-08-24.md               a campanha que motivou
 */

import fs from "node:fs";
import path from "node:path";
import { parse } from "node-html-parser";

// ═══════════════════════════════════════════════════════════════════════════
// VOCABULÁRIOS FECHADOS
// Existem para que as nove telas falem a mesma língua. Valor fora daqui é bug,
// não variação de estilo: a auditoria pediu isso explicitamente depois de ver
// "numero" e "decimal" usados para a mesma coisa em telas diferentes.
// ═══════════════════════════════════════════════════════════════════════════

/** O espaço de resposta de um campo. */
export const TIPOS = Object.freeze({
  INTEIRO: "inteiro",
  DECIMAL: "decimal",
  NUMERO: "numero", // inteiro ou decimal, a tela não distingue
  FRACAO: "fracao",
  RAZAO: "razao", // "a/b" como razão não reduzida
  PERCENTUAL: "percentual", // número lido como porcentagem
  ENUM: "enum", // conjunto fechado, ver restricoes.opcoes
  TEXTO: "texto",
  POSICAO_EM_RETA: "posicao_em_reta",
  ACAO: "acao", // botão: não carrega valor, dispara
  DESCONHECIDO: "desconhecido",
});

/** De onde a afirmação saiu. Ordenado do mais forte para o mais fraco. */
export const FONTES = Object.freeze({
  ATRIBUTO_CTAT: "atributo-ctat",
  CLASSE_CTAT: "classe-ctat",
  ESTRUTURA_TABELA: "estrutura-tabela",
  CABECALHO_DE_COLUNA: "cabecalho-de-coluna",
  CONVENCAO_DE_ID: "convencao-de-id",
});

export const FORCA_DA_FONTE = Object.freeze({
  [FONTES.ATRIBUTO_CTAT]: 5,
  [FONTES.CLASSE_CTAT]: 4,
  [FONTES.ESTRUTURA_TABELA]: 3,
  [FONTES.CABECALHO_DE_COLUNA]: 2,
  [FONTES.CONVENCAO_DE_ID]: 1,
});

/** Como a ordem de preenchimento foi obtida. */
export const ESTRATEGIAS_DE_ORDEM = Object.freeze({
  TABINDEX: "tabindex",
  DEPENDENCIA: "dependencia+documento",
  DOCUMENTO: "documento",
  INDISPONIVEL: "indisponivel",
});

// ═══════════════════════════════════════════════════════════════════════════
// CLASSIFICAÇÃO DE WIDGET
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Widgets do CTAT, na ordem em que devem ser testados (do mais específico para o
 * mais genérico: `CTATTextField` casaria com o prefixo de vários outros).
 *
 * `interativo: false` marca elemento que o aluno LÊ e não preenche. Ele não vira
 * campo, mas o texto dele vira `textoFixo`, porque é informação que o aluno tem
 * e que o agente precisa ter também.
 */
const WIDGETS = [
  {
    re: /\bCTATNumericStepper\b/,
    nome: "CTATNumericStepper",
    tipo: TIPOS.INTEIRO,
    interativo: true,
  },
  {
    re: /\bCTATNumberLine\b/,
    nome: "CTATNumberLine",
    tipo: TIPOS.POSICAO_EM_RETA,
    interativo: true,
  },
  { re: /\bCTATComboBox\b/, nome: "CTATComboBox", tipo: TIPOS.ENUM, interativo: true },
  { re: /\bCTATRadioButton\b/, nome: "CTATRadioButton", tipo: TIPOS.ENUM, interativo: true },
  { re: /\bCTATCheckBox\b/, nome: "CTATCheckBox", tipo: TIPOS.ENUM, interativo: true },
  { re: /\bCTATDoneButton\b/, nome: "CTATDoneButton", tipo: TIPOS.ACAO, interativo: true },
  { re: /\bCTATHintButton\b/, nome: "CTATHintButton", tipo: TIPOS.ACAO, interativo: false },
  { re: /\bCTATSubmitButton\b/, nome: "CTATSubmitButton", tipo: TIPOS.ACAO, interativo: true },
  { re: /\bCTATImageButton\b/, nome: "CTATImageButton", tipo: TIPOS.ACAO, interativo: true },
  { re: /\bCTATButton\b/, nome: "CTATButton", tipo: TIPOS.ACAO, interativo: true },
  { re: /\bCTATTextInput\b/, nome: "CTATTextInput", tipo: TIPOS.NUMERO, interativo: true },
  { re: /\bCTATTextArea\b/, nome: "CTATTextArea", tipo: TIPOS.TEXTO, interativo: true },
  {
    re: /\bCTATGroupingComponent\b/,
    nome: "CTATGroupingComponent",
    tipo: TIPOS.DESCONHECIDO,
    interativo: false,
  },
  { re: /\bCTATTextField\b/, nome: "CTATTextField", tipo: TIPOS.TEXTO, interativo: false },
  { re: /\bCTATHintWindow\b/, nome: "CTATHintWindow", tipo: TIPOS.TEXTO, interativo: false },
  { re: /\bCTATSkillWindow\b/, nome: "CTATSkillWindow", tipo: TIPOS.TEXTO, interativo: false },
];

function classificarWidget(classe) {
  return WIDGETS.find((w) => w.re.test(classe || "")) || null;
}

// ═══════════════════════════════════════════════════════════════════════════
// TIPO POR CABEÇALHO DE COLUNA
// Só usado em tela que é <table> de verdade, com <thead>. O rótulo é lido pelo
// aluno, então é evidência de tela, mais forte que convenção de id.
// ═══════════════════════════════════════════════════════════════════════════

const TIPO_POR_CABECALHO = [
  {
    re: /reduced\s+fraction|fra[cç][aã]o\s+reduzida/i,
    tipo: TIPOS.FRACAO,
    formato: "a/b, reduzida",
  },
  {
    re: /unreduced\s+ratio|raz[aã]o\s+n[aã]o\s+reduzida/i,
    tipo: TIPOS.RAZAO,
    formato: "a/b, sem reduzir",
  },
  { re: /ratio\s+out\s+of\s+100|raz[aã]o.*100/i, tipo: TIPOS.RAZAO, formato: "a/100" },
  { re: /\bpercent\b|porcentagem/i, tipo: TIPOS.PERCENTUAL, formato: "número, lido como %" },
  { re: /\bdecimal\b/i, tipo: TIPOS.DECIMAL, formato: "número com casas decimais" },
  {
    re: /number\s+of|n[uú]mero\s+de|quantidade/i,
    tipo: TIPOS.INTEIRO,
    formato: "inteiro não negativo",
  },
  { re: /\bcost\b|\bprice\b|pre[cç]o|custo/i, tipo: TIPOS.DECIMAL, formato: "valor monetário" },
  { re: /operation|opera[cç][aã]o/i, tipo: TIPOS.ENUM, formato: null },
  {
    re: /scale\s*factor|fator\s+de\s+escala|multiplier|divisor/i,
    tipo: TIPOS.NUMERO,
    formato: null,
  },
  { re: /\btotal\b/i, tipo: TIPOS.NUMERO, formato: null },
];

// ═══════════════════════════════════════════════════════════════════════════
// TIPO POR CONVENÇÃO DE IDENTIFICADOR
//
// A evidência MAIS FRACA do conjunto, e é assim que ela sai marcada. Existe
// porque a maioria dos CTATTextInput não tem cabeçalho de coluna nem atributo
// que declare o tipo, e "campo de texto" é uma descrição inútil para quem tem
// que decidir o que digitar ali.
//
// Nenhuma regra aqui inventa faixa de valor. Só formato.
// ═══════════════════════════════════════════════════════════════════════════

const TIPO_POR_ID = [
  { re: /percent(?!num)/i, tipo: TIPOS.PERCENTUAL, formato: "número, lido como %" },
  // 2026-08-27: este formato dizia "numerador da fração de denominador 100", e o
  // teste de fronteira pegou: o 100 é um literal IMPRESSO na tela do 8.12 que
  // coincide com resposta de passo do especialista. Nomeá-lo aqui entregaria,
  // pela porta dos fundos, exatamente o que a Emenda 4.7 do pré-registro barra.
  // O papel do campo já o descreve sem citar valor nenhum.
  { re: /percentnum/i, tipo: TIPOS.NUMERO, formato: null },
  { re: /scalefactor|multiplierdivisor|^sf\d*$/i, tipo: TIPOS.NUMERO, formato: null },
  { re: /operator|operation|^so\d*$/i, tipo: TIPOS.ENUM, formato: null },
  { re: /denom/i, tipo: TIPOS.INTEIRO, formato: "inteiro, denominador" },
  { re: /orignum|^num$|numerador/i, tipo: TIPOS.INTEIRO, formato: "inteiro, numerador" },
  { re: /^unreduced\d*$|^ratio\d*/i, tipo: TIPOS.RAZAO, formato: "a/b" },
  { re: /^reduced\d*$/i, tipo: TIPOS.FRACAO, formato: "a/b, reduzida" },
  { re: /^decimal\d*$/i, tipo: TIPOS.DECIMAL, formato: null },
  { re: /^target\d*$|^total\d*$/i, tipo: TIPOS.INTEIRO, formato: "inteiro, contagem" },
  { re: /cost|price/i, tipo: TIPOS.DECIMAL, formato: "valor monetário" },
  { re: /^ov\d*$|^cv\d*$/i, tipo: TIPOS.NUMERO, formato: null },
  { re: /^a\d+$|answer|resposta/i, tipo: TIPOS.NUMERO, formato: "o valor que fecha a tarefa" },
  { re: /^f\d$/i, tipo: TIPOS.INTEIRO, formato: "inteiro, parte de uma fração" },
  { re: /numline/i, tipo: TIPOS.POSICAO_EM_RETA, formato: "ponto marcado na reta" },
];

// ═══════════════════════════════════════════════════════════════════════════
// PAPEL LEGÍVEL
// Mesmo dicionário que `descreverCampo` de envelopes.js usava, generalizado para
// os nove pacotes. Serve ao humano que revisa e ao agente que lê o prompt.
// ═══════════════════════════════════════════════════════════════════════════

const PAPEL_POR_ID = [
  [/^total(?=orig|percent|num|denom|operator)/i, "do total"],
  [/^part1/i, "da parte 1"],
  [/^part2/i, "da parte 2"],
];

const PAPEL_BASE = [
  [/orignum/i, "numerador original"],
  [/origdenom/i, "denominador original"],
  [/numscalefactor/i, "fator de escala do numerador"],
  [/denomscalefactor/i, "fator de escala do denominador"],
  [/percentnum/i, "numerador da porcentagem"],
  [/percent/i, "porcentagem"],
  [/operatornum/i, "operação do numerador"],
  [/operatordenom/i, "operação do denominador"],
  [/^target(\d+)$/i, "quantidade do tipo perguntado"],
  [/^total(\d+)$/i, "quantidade total"],
  [/^unreduced(\d+)$/i, "razão não reduzida"],
  [/^ratio100(\d+)$/i, "razão com denominador 100"],
  [/^decimal(\d+)$/i, "forma decimal"],
  [/^reduced(\d+)$/i, "fração reduzida"],
  [/^ov(\d+)$/i, "valor original"],
  [/^cv(\d+)$/i, "valor convertido"],
  [/^sf(\d+)$/i, "fator de escala"],
  [/^so(\d+)$/i, "operação de escala"],
  [/^a(\d+)$/i, "campo de resposta"],
  [/^f1$/i, "numerador da fração"],
  [/^f2$/i, "denominador da fração"],
  [/numline\w*_denom$/i, "número de divisões da reta"],
  [/numline(\d*)_?nolabel/i, "reta numérica sem rótulo"],
  [/numline/i, "reta numérica"],
  [/equals_combo/i, "sinal de relação"],
  [/^r1_user$/i, "numerador que o aluno escreve"],
  [/multiplierdivisortickets/i, "multiplicador ou divisor da quantidade"],
  [/multiplierdivisorcost/i, "multiplicador ou divisor do preço"],
  [/operationtickets/i, "operação sobre a quantidade"],
  [/operationcost/i, "operação sobre o preço"],
  [/totalcost/i, "preço resultante"],
  [/totaltickets/i, "quantidade resultante"],
  [/chooseoption/i, "escolha da melhor opção"],
  [/nextbutton/i, "avança para a próxima linha"],
  [/^done$/i, "botão de concluir"],
  [/^submit\d*$/i, "confirma a divisão da reta"],
];

function descreverPapel(id) {
  const s = String(id || "");
  const base = PAPEL_BASE.find(([re]) => re.test(s));
  const qual = PAPEL_POR_ID.find(([re]) => re.test(s));
  if (!base) return null;
  return qual ? `${base[1]} ${qual[1]}` : base[1];
}

// ═══════════════════════════════════════════════════════════════════════════
// TRAVESSIA DO DOCUMENTO
// ═══════════════════════════════════════════════════════════════════════════

/** Percorre a árvore em ordem de documento, chamando `visita(no, caminho)`. */
function percorrer(no, visita, caminho = []) {
  for (const filho of no.childNodes || []) {
    if (filho.nodeType !== 1) continue;
    visita(filho, caminho);
    percorrer(filho, visita, [...caminho, filho]);
  }
}

const attr = (el, nome) => el.getAttribute?.(nome) ?? null;
const classeDe = (el) => attr(el, "class") || "";
const textoDireto = (el) =>
  (el.childNodes || [])
    .filter((n) => n.nodeType === 3)
    .map((n) => n.rawText)
    .join(" ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** O ancestral mais próximo que casa com o predicado. */
function ancestral(caminho, pred) {
  for (let i = caminho.length - 1; i >= 0; i--) if (pred(caminho[i])) return caminho[i];
  return null;
}

const ehLinha = (el) =>
  el.rawTagName === "tr" || /\brow\b/.test(classeDe(el)) || /\bline_block\b/.test(classeDe(el));
const ehCelula = (el) =>
  el.rawTagName === "td" || el.rawTagName === "th" || /\bcell\b/.test(classeDe(el));

// ═══════════════════════════════════════════════════════════════════════════
// EXTRAÇÃO
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Lê um HTML de interface do CTAT e devolve o modelo de restrições da tela.
 *
 * @param {string} htmlPath  caminho do arquivo
 * @param {{pacote?: string, titulo?: string}} meta
 * @returns {object} modelo, pronto para virar JSON
 */
export function extrairRestricoesDeTela(htmlPath, meta = {}) {
  const html = fs.readFileSync(htmlPath, "utf8");
  const raiz = parse(html, { lowerCaseTagName: false, comment: false });

  const campos = [];
  const textoFixo = [];
  // 2026-08-27: id DUPLICADO. O HTML do 7.15 declara `id="row1_1"` duas vezes,
  // no CTATGroupingComponent e na div.inner_table da Opção 1. Indexar por id
  // faria os dois colidirem em silêncio. Aqui o segundo em diante ganha sufixo
  // e o fato fica registrado em `limitacoes`.
  const idsVistos = new Map();
  const idsDuplicados = [];
  const gruposPorChave = new Map();
  const separadoresPorLinha = new Map(); // chave da linha → posições de "=" dentro dela
  let ordemDoc = 0;

  // ── cabeçalhos de coluna, quando a tela é uma <table> de verdade ──────────
  const cabecalhos = [];
  for (const thead of raiz.querySelectorAll("thead")) {
    for (const th of thead.querySelectorAll("th")) {
      cabecalhos.push(th.text.replace(/\s+/g, " ").trim());
    }
  }

  // ── passada única, em ordem de documento ─────────────────────────────────
  percorrer(raiz, (el, caminho) => {
    const classe = classeDe(el);
    const w = classificarWidget(classe);

    // Células separadoras: "=" e "%" impressos entre colunas. São o que declara,
    // na própria tela, qual lado é entrada e qual é resultado.
    if (!w && ehCelula(el)) {
      const t = textoDireto(el);
      if (t === "=" || t === "%") {
        const linha = ancestral(caminho, ehLinha);
        const chave = linha ? chaveDoNo(linha) : "_sem_linha";
        if (!separadoresPorLinha.has(chave)) separadoresPorLinha.set(chave, []);
        separadoresPorLinha.get(chave).push({ simbolo: t, ordem: ordemDoc });
        textoFixo.push({ texto: t, papel: "separador", onde: `linha ${chave}` });
      }
      return;
    }
    if (!w) return;

    let id = attr(el, "id");
    const nome = attr(el, "name");
    const texto = textoDireto(el);
    if (id) {
      const n = (idsVistos.get(id) || 0) + 1;
      idsVistos.set(id, n);
      if (n > 1) {
        idsDuplicados.push(id);
        id = `${id}__${n}`;
      }
    }

    // Elemento de exibição: não é campo, mas o texto dele é informação de tela.
    if (!w.interativo) {
      if (texto) {
        textoFixo.push({
          texto,
          papel: classificarTextoFixo(texto, el, caminho),
          onde: descreverLocal(caminho, id),
          ...(id ? { id } : {}),
        });
      }
      // Um CTATTextField COM id e SEM texto é preenchido em tempo de execução
      // pelo tutor (enunciado, rótulos variáveis). Registramos como exibição,
      // porque o agente precisa saber que aquilo existe e não é dele.
      if (id && !texto) {
        textoFixo.push({
          texto: null,
          papel: "exibicao-dinamica",
          onde: descreverLocal(caminho, id),
          id,
        });
      }
      return;
    }

    ordemDoc += 1;

    const linha = ancestral(caminho, ehLinha);
    const celula = ancestral(caminho, ehCelula);
    // Sem linha de tabela (telas em grade CSS, como 6.27 e 7.12), o agrupamento
    // vem do container nomeado mais próximo: #diagram, #solution, #compare.
    const container = linha
      ? null
      : ancestral(caminho, (a) => attr(a, "id") && a.rawTagName !== "body");
    const chaveLinha = linha
      ? chaveDoNo(linha)
      : container
        ? `bloco_${attr(container, "id")}`
        : null;

    // Empilhamento por <hr> dentro da mesma célula: o primeiro widget é o de
    // cima (numerador), o segundo é o de baixo (denominador). O CTAT usa isso
    // para desenhar fração sem tabela aninhada.
    const empilhamento = posicaoNoEmpilhamento(el, celula);

    const rotuloDaLinha = linha ? rotuloDe(linha) : container ? attr(container, "id") : null;
    const indiceDaColuna = celula && linha ? indiceDaCelula(celula, linha) : null;
    // Só linha de tabela DE VERDADE (<tr>) autoriza a regra de dependência por
    // coluna. No 7.15 as quatro linhas `rowN_*` são pseudo-tabelas em div que
    // ocupam a MESMA célula visual e são exibidas uma de cada vez pelos botões
    // de avançar: ali a ordem do documento é sequência TEMPORAL, não
    // empilhamento, e ler coluna daquilo inventa 50 dependências falsas.
    const linhaDeTabelaReal = linha?.rawTagName === "tr";
    const cabecalho = indiceDaColuna != null ? cabecalhos[indiceDaColuna] || null : null;

    const restricoes = derivarRestricoes({ el, w, id: id || nome, cabecalho });

    const campo = {
      id: id || null,
      nome: nome || undefined,
      chave:
        id || nome || chaveEstrutural({ w, rotuloDaLinha, empilhamento, chaveLinha, ordemDoc }),
      ordemNoDocumento: ordemDoc,
      widget: w.nome,
      interativo: true,
      restricoes: restricoes.restricoes,
      papel:
        descreverPapel(id || nome) ||
        papelEstrutural({ w, rotuloDaLinha, empilhamento, cabecalho }) ||
        cabecalho ||
        null,
      grupo: chaveLinha,
      rotuloDoGrupo: rotuloDaLinha,
      coluna: cabecalho,
      indiceDaColuna,
      linhaDeTabelaReal,
      empilhamento,
      tabindex: attr(el, "tabindex") ? Number(attr(el, "tabindex")) : null,
      ...(w.nome === "CTATRadioButton" && texto ? { rotuloDoBotao: texto } : {}),
      dependeDe: [],
      evidencia: restricoes.evidencia,
    };

    // Dependências declaradas por atributo. São as mais fortes que existem:
    // o autor da interface escreveu, no HTML, que um campo controla outro.
    const ctrl = attr(el, "data-ctat-ctrl-denominator");
    if (ctrl) {
      campo.dependeDe.push({
        de: ctrl,
        motivo: `a tela declara data-ctat-ctrl-denominator="${ctrl}"`,
        fonte: FONTES.ATRIBUTO_CTAT,
      });
    }
    const alvo = attr(el, "data-ctat-target");
    if (alvo) {
      campo.dependeDe.push({
        de: alvo,
        motivo: `este controle confirma o valor de "${alvo}" (data-ctat-target)`,
        fonte: FONTES.ATRIBUTO_CTAT,
      });
    }

    campos.push(campo);

    if (chaveLinha) {
      if (!gruposPorChave.has(chaveLinha)) {
        gruposPorChave.set(chaveLinha, {
          id: chaveLinha,
          rotulo: rotuloDaLinha,
          tipo: linha ? "linha" : "bloco",
          campos: [],
        });
      }
      gruposPorChave.get(chaveLinha).campos.push(campo.chave);
    }
  });

  // ── grupo de rádio: N widgets com o mesmo `name` são UM campo ────────────
  //
  // O CTATRadioButton é renderizado um por opção, mas para quem responde é um
  // campo só, com espaço de resposta fechado. Colapsar aqui é o que faz o modelo
  // bater com o vocabulário do CTAT, que nomeia o GRUPO (`chooseOption`) e não
  // cada botão.
  colapsarGruposDeRadio(campos);

  // ── barras de fração desenhadas por <hr id="fractionN"> (6.27, 7.12) ─────
  for (const hr of raiz.querySelectorAll("hr[id]")) {
    const id = attr(hr, "id");
    if (!/^fraction\d*$/i.test(id || "")) continue;
    textoFixo.push({
      texto: null,
      papel: "barra-de-fracao",
      onde: `#${id}`,
      id,
    });
  }

  // ── grupos declarados por CTATGroupingComponent (7.15) ───────────────────
  for (const g of raiz.querySelectorAll("[data-ctat-componentlist]")) {
    const lista = (attr(g, "data-ctat-componentlist") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lista.length) continue;
    const id = attr(g, "id") || `grupo${gruposPorChave.size + 1}`;
    gruposPorChave.set(id, {
      id,
      rotulo: id,
      tipo: "grupo-declarado",
      campos: lista,
      evidencia: { fonte: FONTES.ATRIBUTO_CTAT, trecho: `data-ctat-componentlist` },
    });
  }

  // ── dependências estruturais ─────────────────────────────────────────────
  aplicarDependenciaDoConcluir(campos);
  aplicarDependenciaPorSeparador(campos, separadoresPorLinha);
  aplicarDependenciaPorColuna(campos, cabecalhos.length > 0);
  marcarGruposIsomorfos([...gruposPorChave.values()], campos);

  const ordem = ordemDePreenchimento(campos);

  return {
    pacote: meta.pacote || path.basename(htmlPath, path.extname(htmlPath)),
    titulo: meta.titulo || (raiz.querySelector("title")?.text || "").trim() || null,
    arquivo: meta.arquivoRelativo || path.basename(htmlPath),
    proveniencia: {
      fonte: "HTML da interface do aluno",
      naoUsado: ["*.brd (grafo do especialista)", "package.xml (manifesto autorado)"],
      declaracao:
        "Nenhuma restrição deste arquivo foi derivada do grafo do especialista nem das respostas corretas.",
    },
    resumo: {
      camposInterativos: campos.length,
      comId: campos.filter((c) => c.id).length,
      semId: campos.filter((c) => !c.id).length,
      grupos: gruposPorChave.size,
      estrategiaDeOrdem: ordem.estrategia,
      tiposUsados: [...new Set(campos.map((c) => c.restricoes.tipo))].sort(),
      fontesUsadas: [...new Set(campos.map((c) => c.evidencia.fonte))].sort(
        (a, b) => FORCA_DA_FONTE[b] - FORCA_DA_FONTE[a]
      ),
    },
    textoFixo,
    grupos: [...gruposPorChave.values()],
    campos,
    ordemDePreenchimento: ordem,
    limitacoes: levantarLimitacoes(campos, ordem, { idsDuplicados }),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// DERIVAÇÃO DE RESTRIÇÕES POR CAMPO
// ═══════════════════════════════════════════════════════════════════════════

function derivarRestricoes({ el, w, id, cabecalho }) {
  const r = {
    tipo: w.tipo,
    formato: null,
    opcoes: null,
    minimo: null,
    maximo: null,
    passo: null,
    valorInicial: null,
  };
  let fonte = FONTES.CLASSE_CTAT;
  let trecho = `class="${w.nome}"`;

  // (1) atributos que o autor da interface DECLAROU. Evidência mais forte.
  const labels = attr(el, "data-ctat-labels");
  if (labels) {
    r.opcoes = labels
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && s !== "--");
    r.tipo = TIPOS.ENUM;
    r.formato = `uma de: ${r.opcoes.join(" | ")}`;
    fonte = FONTES.ATRIBUTO_CTAT;
    trecho = `data-ctat-labels="${labels}"`;
  }
  for (const [a, k] of [
    ["min", "minimo"],
    ["max", "maximo"],
    ["step", "passo"],
    ["value", "valorInicial"],
  ]) {
    const v = attr(el, a);
    if (v != null && v !== "") {
      r[k] = v;
      fonte = FONTES.ATRIBUTO_CTAT;
      trecho = `${a}="${v}"`;
    }
  }
  if (r.minimo != null || r.maximo != null) {
    r.formato = `inteiro de ${r.minimo ?? "?"} a ${r.maximo ?? "?"}${r.passo ? `, de ${r.passo} em ${r.passo}` : ""}`;
  }
  if (attr(el, "data-ctat-snap") === "true") {
    r.formato = (r.formato ? r.formato + "; " : "") + "o ponto encaixa nas marcas da reta";
    if (fonte !== FONTES.ATRIBUTO_CTAT) {
      fonte = FONTES.ATRIBUTO_CTAT;
      trecho = 'data-ctat-snap="true"';
    }
  }

  // (2) cabeçalho de coluna: o aluno lê o rótulo no topo.
  if (fonte !== FONTES.ATRIBUTO_CTAT && cabecalho) {
    const m = TIPO_POR_CABECALHO.find((x) => x.re.test(cabecalho));
    if (m) {
      r.tipo = m.tipo;
      if (m.formato) r.formato = m.formato;
      fonte = FONTES.CABECALHO_DE_COLUNA;
      trecho = `<th>${cabecalho}</th>`;
    }
  }

  // (3) convenção de identificador. A mais fraca, e sai marcada como tal.
  if (
    (fonte === FONTES.CLASSE_CTAT || r.tipo === TIPOS.NUMERO || r.tipo === TIPOS.TEXTO) &&
    id &&
    w.tipo !== TIPOS.ACAO
  ) {
    const m = TIPO_POR_ID.find((x) => x.re.test(id));
    if (m) {
      r.tipo = m.tipo;
      if (m.formato && !r.formato) r.formato = m.formato;
      if (fonte === FONTES.CLASSE_CTAT) {
        fonte = FONTES.CONVENCAO_DE_ID;
        trecho = `id="${id}"`;
      }
    }
  }

  if (w.tipo === TIPOS.ACAO) {
    r.formato = "não carrega valor: dispara uma ação";
  }

  return { restricoes: r, evidencia: { fonte, trecho } };
}

/**
 * Colapsa botões de rádio que compartilham `name` num único campo enum.
 * As opções passam a ser o texto de cada botão, que é o que o aluno lê e clica.
 */
function colapsarGruposDeRadio(campos) {
  const porNome = new Map();
  for (const c of campos) {
    if (c.widget !== "CTATRadioButton") continue;
    const n = c.nome || c.id;
    if (!n) continue;
    if (!porNome.has(n)) porNome.set(n, []);
    porNome.get(n).push(c);
  }
  for (const [nome, grupo] of porNome) {
    if (grupo.length < 2) continue;
    const primeiro = grupo[0];
    primeiro.chave = nome;
    primeiro.nome = nome;
    primeiro.restricoes.tipo = TIPOS.ENUM;
    primeiro.restricoes.opcoes = grupo
      .map((g) => g.rotuloDoBotao || g.papel || g.id)
      .filter(Boolean);
    primeiro.restricoes.formato = primeiro.restricoes.opcoes.length
      ? `uma de: ${primeiro.restricoes.opcoes.join(" | ")}`
      : "uma opção do grupo";
    primeiro.evidencia = {
      fonte: FONTES.ATRIBUTO_CTAT,
      trecho: `${grupo.length} CTATRadioButton com name="${nome}"`,
    };
    primeiro.papel = primeiro.papel || `escolha entre ${grupo.length} opções`;
    for (const outro of grupo.slice(1)) {
      const i = campos.indexOf(outro);
      if (i >= 0) campos.splice(i, 1);
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// DEPENDÊNCIAS ESTRUTURAIS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * O botão de concluir depende de todos os campos que carregam valor.
 *
 * Não é inferência sobre a solução: é a definição do widget. Um CTATDoneButton
 * declara "o problema acabou", e não existe leitura da tela em que ele venha
 * antes de um campo por preencher.
 */
function aplicarDependenciaDoConcluir(campos) {
  const concluir = campos.filter((c) => c.widget === "CTATDoneButton");
  if (!concluir.length) return;
  const comValor = campos.filter((c) => c.restricoes.tipo !== TIPOS.ACAO);
  for (const b of concluir) {
    for (const c of comValor) {
      b.dependeDe.push({
        de: c.chave,
        motivo:
          "o botão de concluir encerra o problema, então vem depois de todo campo que carrega valor",
        fonte: FONTES.CLASSE_CTAT,
      });
    }
  }
}

/**
 * Célula à direita de um "=" impresso depende das células à esquerda dele,
 * na mesma linha. É a leitura literal do sinal de igual: o que está depois é
 * consequência do que está antes. Fonte: estrutura-tabela.
 */
function aplicarDependenciaPorSeparador(campos, separadoresPorLinha) {
  for (const [chaveLinha, seps] of separadoresPorLinha) {
    if (!seps.length) continue;
    const daLinha = campos.filter((c) => c.grupo === chaveLinha);
    if (daLinha.length < 2) continue;
    const cortes = seps.map((s) => s.ordem).sort((a, b) => a - b);
    const faixa = (c) => cortes.filter((x) => x < c.ordemNoDocumento).length;
    for (const c of daLinha) {
      const meu = faixa(c);
      if (meu === 0) continue;
      for (const outro of daLinha) {
        if (faixa(outro) < meu) {
          c.dependeDe.push({
            de: outro.chave,
            motivo: `na mesma linha, este campo está depois de um "=" impresso e "${outro.chave}" está antes`,
            fonte: FONTES.ESTRUTURA_TABELA,
          });
        }
      }
    }
  }
}

/**
 * Numa <table> com cabeçalho, coluna à direita depende das anteriores da mesma
 * linha. É a ordem de leitura que a tabela impõe.
 *
 * Evidência mais fraca que o separador "=", e por isso separada: um revisor pode
 * derrubar só esta filtrando por fonte `cabecalho-de-coluna`.
 */
function aplicarDependenciaPorColuna(campos, temCabecalho) {
  if (!temCabecalho) return;
  const porLinha = new Map();
  for (const c of campos) {
    if (!c.grupo || c.indiceDaColuna == null || !c.linhaDeTabelaReal) continue;
    if (!porLinha.has(c.grupo)) porLinha.set(c.grupo, []);
    porLinha.get(c.grupo).push(c);
  }
  for (const lista of porLinha.values()) {
    lista.sort((a, b) => a.indiceDaColuna - b.indiceDaColuna);
    for (let i = 1; i < lista.length; i++) {
      const anterior = lista[i - 1];
      if (lista[i].dependeDe.some((d) => d.de === anterior.chave)) continue;
      lista[i].dependeDe.push({
        de: anterior.chave,
        motivo: `coluna "${lista[i].coluna}" vem depois de "${anterior.coluna}" na mesma linha da tabela`,
        fonte: FONTES.CABECALHO_DE_COLUNA,
      });
    }
  }
}

/** Grupos com a mesma assinatura de tipos são isomorfos: a tela repete a estrutura. */
function marcarGruposIsomorfos(grupos, campos) {
  const porChave = new Map(campos.map((c) => [c.chave, c]));
  const assinatura = (g) =>
    g.campos
      .map((k) => porChave.get(k)?.restricoes?.tipo)
      .filter(Boolean)
      .join(">");
  const porAssinatura = new Map();
  for (const g of grupos) {
    if (g.tipo !== "linha") continue;
    const a = assinatura(g);
    if (!a) continue;
    if (!porAssinatura.has(a)) porAssinatura.set(a, []);
    porAssinatura.get(a).push(g);
  }
  for (const iguais of porAssinatura.values()) {
    if (iguais.length < 2) continue;
    for (const g of iguais) g.isomorfoA = iguais.filter((x) => x !== g).map((x) => x.id);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ORDEM DE PREENCHIMENTO
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Devolve NÍVEIS, não uma fila.
 *
 * Campos no mesmo nível podem ser preenchidos em qualquer ordem entre si; nenhum
 * campo do nível N pode ser preenchido antes de o nível N-1 estar completo.
 *
 * Essa forma é deliberada. Uma fila linear onde a tela permite escolha seria
 * inventar restrição, e restrição inventada sobre a ordem é, na prática, ditar
 * o caminho de solução. Níveis dizem o que a tela realmente impõe.
 */
export function ordemDePreenchimento(campos) {
  const comTab = campos.filter((c) => c.tabindex != null);

  // (1) tabindex: o autor da interface declarou a ordem. Nada supera isso.
  if (
    comTab.length >= 2 &&
    comTab.length >= campos.filter((c) => c.restricoes.tipo !== TIPOS.ACAO).length * 0.5
  ) {
    const ordenado = [...campos].sort((a, b) => {
      const ta = a.tabindex ?? Number.POSITIVE_INFINITY;
      const tb = b.tabindex ?? Number.POSITIVE_INFINITY;
      return ta - tb || a.ordemNoDocumento - b.ordemNoDocumento;
    });
    const niveis = [];
    let atual = null;
    for (const c of ordenado) {
      const t = c.tabindex ?? null;
      if (atual === null || t !== atual) {
        niveis.push([c.chave]);
        atual = t;
      } else niveis[niveis.length - 1].push(c.chave);
    }
    return {
      estrategia: ESTRATEGIAS_DE_ORDEM.TABINDEX,
      justificativa:
        "O HTML da interface declara tabindex em cada campo. É a ordem de tabulação escrita pelo autor da tela, não uma inferência nossa.",
      niveis,
      sequencia: ordenado.map((c) => c.chave),
      cobertura: `${comTab.length}/${campos.length} campos com tabindex`,
    };
  }

  // (2) ordenação topológica das dependências, desempatada pela posição no doc.
  const porChave = new Map(campos.map((c) => [c.chave, c]));
  const pendentes = new Map(
    campos.map((c) => [
      c.chave,
      new Set(c.dependeDe.map((d) => d.de).filter((k) => porChave.has(k))),
    ])
  );
  const niveis = [];
  const resolvidos = new Set();
  let guarda = 0;
  while (resolvidos.size < campos.length && guarda++ < campos.length + 5) {
    const nivel = campos
      .filter((c) => !resolvidos.has(c.chave))
      .filter((c) => [...pendentes.get(c.chave)].every((k) => resolvidos.has(k)))
      .sort((a, b) => a.ordemNoDocumento - b.ordemNoDocumento)
      .map((c) => c.chave);
    if (!nivel.length) break; // ciclo: cai no fallback abaixo
    nivel.forEach((k) => resolvidos.add(k));
    niveis.push(nivel);
  }

  const faltando = campos.filter((c) => !resolvidos.has(c.chave));
  if (faltando.length) {
    niveis.push(
      faltando.sort((a, b) => a.ordemNoDocumento - b.ordemNoDocumento).map((c) => c.chave)
    );
  }

  const temDependencia = campos.some((c) => c.dependeDe.length);
  return {
    estrategia: temDependencia ? ESTRATEGIAS_DE_ORDEM.DEPENDENCIA : ESTRATEGIAS_DE_ORDEM.DOCUMENTO,
    justificativa: temDependencia
      ? 'Ordenação topológica das dependências que a tela declara ("=" impresso, coluna de tabela, atributo de controle), desempatada pela posição no documento.'
      : "A tela não declara dependência entre campos; sobra a ordem em que eles aparecem no documento, que é a ordem visual de leitura.",
    niveis,
    sequencia: niveis.flat(),
    cobertura: `${campos.filter((c) => c.dependeDe.length).length}/${campos.length} campos com dependência declarada`,
    ...(faltando.length
      ? { avisoDeCiclo: `${faltando.length} campo(s) em ciclo de dependência` }
      : {}),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// AUXILIARES
// ═══════════════════════════════════════════════════════════════════════════

let contadorDeNo = 0;
const chavesDeNo = new WeakMap();
function chaveDoNo(no) {
  if (!chavesDeNo.has(no)) {
    const id = attr(no, "id");
    chavesDeNo.set(no, id ? `linha_${id}` : `linha_${++contadorDeNo}`);
  }
  return chavesDeNo.get(no);
}

/** O rótulo da linha é a primeira célula com texto e sem widget interativo. */
function rotuloDe(linha) {
  for (const filho of linha.childNodes || []) {
    if (filho.nodeType !== 1) continue;
    const t = filho.text?.replace(/\s+/g, " ").trim();
    if (t && !/CTAT(TextInput|ComboBox|NumberLine|NumericStepper)/.test(filho.innerHTML || "")) {
      if (t.length <= 40 && t !== "=" && t !== "%") return t;
    }
  }
  return null;
}

function indiceDaCelula(celula, linha) {
  const irmaos = (linha.childNodes || []).filter((n) => n.nodeType === 1 && ehCelula(n));
  const i = irmaos.indexOf(celula);
  return i >= 0 ? i : null;
}

/**
 * Dentro de uma célula, o CTAT empilha dois campos separados por <hr> para
 * desenhar uma fração. O primeiro é o de cima.
 */
function posicaoNoEmpilhamento(el, celula) {
  if (!celula) return null;
  const filhos = (celula.childNodes || []).filter((n) => n.nodeType === 1);
  if (!filhos.some((f) => f.rawTagName === "hr")) return null;
  const antesDoHr = [];
  let passou = false;
  for (const f of filhos) {
    if (f.rawTagName === "hr") {
      passou = true;
      continue;
    }
    if (!passou) antesDoHr.push(f);
  }
  return antesDoHr.includes(el) ? "numerador" : "denominador";
}

/**
 * Identificador estável para widget que o HTML não nomeia.
 *
 * O CTAT deixa os CTATComboBox de operação sem id em vários pacotes (6 dos 25
 * campos do 8.12). Nomeá-los por ordem de documento seria frágil: qualquer
 * edição da tela renumeraria tudo. Aqui a chave sai da ESTRUTURA, que é estável
 * enquanto o layout for o mesmo: rótulo da linha, posição no empilhamento e
 * tipo de widget.
 */
function chaveEstrutural({ w, rotuloDaLinha, empilhamento, chaveLinha, ordemDoc }) {
  const grupo = slug(rotuloDaLinha) || chaveLinha || "tela";
  if (w.nome === "CTATDoneButton") return "done";
  const tipo =
    {
      CTATComboBox: "menu",
      CTATRadioButton: "opcao",
      CTATDoneButton: "concluir",
      CTATButton: "botao",
      CTATSubmitButton: "confirmar",
      CTATTextInput: "campo",
    }[w.nome] || w.nome.replace(/^CTAT/, "").toLowerCase();
  return [grupo, tipo, empilhamento, empilhamento ? null : ordemDoc]
    .filter(Boolean)
    .join("_")
    .toLowerCase();
}

/**
 * Papel legível derivado da ESTRUTURA da tela, para quem não tem id.
 * Evidência: rótulo da linha (que o aluno lê) mais posição no empilhamento
 * (que o <hr> desenha na tela).
 */
function papelEstrutural({ w, rotuloDaLinha, empilhamento, cabecalho }) {
  const acao = {
    CTATComboBox: "escolha da operação",
    CTATRadioButton: "escolha",
    CTATDoneButton: "botão de concluir",
    CTATSubmitButton: "confirmação",
    CTATButton: "botão",
  }[w.nome];
  if (!acao) return null;
  const onde = [];
  if (empilhamento) onde.push(`do ${empilhamento}`);
  if (rotuloDaLinha) onde.push(`de "${rotuloDaLinha}"`);
  else if (cabecalho) onde.push(`na coluna "${cabecalho}"`);
  return onde.length ? `${acao} ${onde.join(" ")}` : acao;
}

const slug = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || null;

function classificarTextoFixo(texto, el, caminho) {
  if (/^\d+([.,]\d+)?$/.test(texto)) return "valor-fixo";
  if (texto === "=" || texto === "%" || texto === "+" || texto === "-") return "separador";
  if (texto.length > 60) return "instrucao";
  if (ancestral(caminho, (a) => a.rawTagName === "thead")) return "cabecalho";
  return "rotulo";
}

function descreverLocal(caminho, id) {
  const sec = ancestral(caminho, (a) => a.rawTagName === "section" || a.rawTagName === "table");
  const cls = sec ? classeDe(sec).replace(/\s+/g, " ").trim() : "";
  return [cls || sec?.rawTagName, id ? `#${id}` : null].filter(Boolean).join(" ") || "corpo";
}

function levantarLimitacoes(campos, ordem, extra = {}) {
  const lim = [];
  if (extra.idsDuplicados?.length) {
    const unicos = [...new Set(extra.idsDuplicados)];
    lim.push(
      `O HTML declara ${unicos.length} identificador(es) mais de uma vez (${unicos.join(", ")}). ` +
        `As ocorrências seguintes receberam sufixo "__2" para não colidirem, mas isso significa que ` +
        `o documento é ambíguo sobre qual widget o CTAT endereça por esse nome.`
    );
  }
  const semId = campos.filter((c) => !c.id);
  if (semId.length) {
    lim.push(
      `${semId.length} widget(s) interativo(s) não têm identificador no HTML; foram nomeados pela posição no documento e não é possível casá-los com o vocabulário do CTAT sem heurística.`
    );
  }
  const fracos = campos.filter((c) => c.evidencia.fonte === FONTES.CONVENCAO_DE_ID);
  if (fracos.length) {
    lim.push(
      `${fracos.length} campo(s) tiveram o tipo inferido pela convenção do identificador, que é a evidência mais fraca da escala. Estão marcados com fonte "convencao-de-id" e podem ser descartados em bloco.`
    );
  }
  if (ordem.estrategia === ESTRATEGIAS_DE_ORDEM.DOCUMENTO) {
    lim.push(
      "A tela não declara ordem de preenchimento nem dependência entre campos; a ordem emitida é a de leitura do documento e NÃO deve ser lida como sequência obrigatória."
    );
  }
  if (campos.every((c) => c.restricoes.minimo == null && c.restricoes.maximo == null)) {
    lim.push(
      "Nenhum campo desta tela declara faixa de valor. Nenhuma faixa foi inventada: min/max saem nulos de propósito."
    );
  }
  return lim;
}

// ═══════════════════════════════════════════════════════════════════════════
// SAÍDA PARA O PROMPT DO AGENTE
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Converte o modelo em texto para o prompt dos agentes-aluno.
 *
 * O que ele entrega, e o que NÃO entrega:
 *   ENTREGA  → tipo e formato de cada campo, opções fechadas, faixa quando a tela
 *              declara, agrupamento, e a ordem em NÍVEIS.
 *   NÃO ENTREGA → nenhum valor de resposta, nenhum método de resolução, nenhuma
 *              indicação de quantos passos o problema tem.
 *
 * @param {object} modelo
 * @param {{comOrdem?: boolean, comTipos?: boolean}} opts  para montar braços do experimento
 */
export function paraPrompt(modelo, opts = {}) {
  const comOrdem = opts.comOrdem !== false;
  const comTipos = opts.comTipos !== false;
  const comInstrucaoDaTela = opts.comInstrucaoDaTela === true; // ver nota abaixo
  const campos = modelo.campos || [];
  if (!campos.length) return "";

  const L = [];
  L.push("=== RESTRIÇÕES DA TELA (autore SOBRE ela) ===");
  L.push(
    `A tela do aluno tem ${campos.length} campo(s) preenchíveis. Abaixo estão o tipo de dado que ` +
      `cada um aceita e a ordem em que a tela permite preenchê-los.`
  );

  // NOTA DE MÉTODO. O texto de INSTRUÇÃO impresso na tela (por exemplo "usando o
  // método de frações equivalentes", no 8.12) fica FORA por padrão. Ele é lido
  // pelo aluno, mas não é restrição estrutural: é prescrição de método, e
  // entregá-lo muda o construto medido de "o agente descobre a decomposição"
  // para "o agente segue instrução escrita". Fica atrás de uma opção explícita
  // para poder virar um braço declarado, nunca por acidente.
  if (comInstrucaoDaTela) {
    const instr = (modelo.textoFixo || []).filter((t) => t.papel === "instrucao" && t.texto);
    if (instr.length) {
      L.push("");
      L.push("Instrução impressa na tela:");
      for (const t of instr) L.push(`  "${t.texto}"`);
    }
  }

  const blocos = (modelo.grupos || []).filter((g) => g.campos.length > 1);
  if (blocos.length > 1) {
    L.push("");
    L.push(`ORGANIZAÇÃO: a tela tem ${blocos.length} bloco(s).`);
    for (const g of blocos) {
      const rot = new Map(blocos.map((x) => [x.id, x.rotulo || x.id]));
      const iso = g.isomorfoA?.length
        ? `  (estrutura idêntica à de: ${g.isomorfoA.map((k) => rot.get(k) || k).join(", ")})`
        : "";
      L.push(`  ${g.rotulo || g.id}: ${g.campos.length} campo(s)${iso}`);
    }
  }

  L.push("");
  L.push("CAMPOS E O QUE CADA UM ACEITA:");
  for (const c of campos) {
    const r = c.restricoes;
    const p = [`${String(c.ordemNoDocumento).padStart(2)}. "${c.chave}"`];
    if (comTipos) {
      if (r.opcoes?.length) p.push(`ESCOLHA FECHADA: ${r.opcoes.join(" | ")}`);
      else {
        p.push(`aceita ${r.tipo}`);
        if (r.formato) p.push(r.formato);
      }
      // A faixa já viaja dentro de `formato` quando a tela a declara; repetir
      // seria ruído no prompt.
      if ((r.minimo != null || r.maximo != null) && !/\d\s*a\s*\d/.test(r.formato || "")) {
        p.push(`faixa: ${r.minimo ?? "?"} a ${r.maximo ?? "?"}`);
      }
    }
    if (c.papel) p.push(c.papel);
    L.push(`  ${p.join("  ·  ")}`);
  }

  if (comOrdem && modelo.ordemDePreenchimento?.niveis?.length > 1) {
    const o = modelo.ordemDePreenchimento;
    L.push("");
    L.push(`ORDEM DE PREENCHIMENTO que a tela impõe (${o.niveis.length} etapas):`);
    o.niveis.forEach((n, i) => L.push(`  ETAPA ${i + 1}: ${n.join(", ")}`));
    L.push("");
    L.push(
      "REGRA FORTE DA SEQUÊNCIA: percorra as ETAPAS na ordem acima. Nenhum passo de uma etapa " +
        "pode aparecer antes de todos os passos das etapas anteriores. Dentro da MESMA etapa a " +
        "ordem é livre, porque a tela não impõe nenhuma. Não pule etapa: se a etapa 2 depende da " +
        "1, é porque o valor da 2 só existe depois que a 1 foi preenchida."
    );
    if (o.estrategia === ESTRATEGIAS_DE_ORDEM.TABINDEX) {
      L.push(
        "Esta sequência é a ordem de tabulação declarada no próprio HTML da tela, não uma sugestão."
      );
    }
  }

  L.push("");
  L.push(
    "REGRA FORTE DO TIPO: o valor de um passo é o que o aluno DIGITA OU ESCOLHE naquele campo, " +
      "e tem que CABER no tipo declarado acima. Campo de escolha fechada recebe a opção exata, " +
      "nunca uma descrição dela. Campo numérico recebe um número já calculado, nunca a conta " +
      "escrita nem uma frase."
  );
  L.push(
    "O que a tela NÃO diz, e você decide: qual é o método de resolução, quais valores entram em " +
      "cada campo, e quantos passos o problema tem. Estas restrições dizem apenas o formato e a " +
      "sequência, não a solução."
  );

  return "\n" + L.join("\n") + "\n";
}

// ═══════════════════════════════════════════════════════════════════════════
// ALINHAMENTO COM O VOCABULÁRIO DO ENVELOPE A
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Casa os campos extraídos da TELA com os identificadores que o Envelope A já
 * usa, para que o modelo de restrições fale a mesma língua do resto do sistema.
 *
 * Por que é preciso: o CTAT nomeia internamente widgets que o HTML deixa sem
 * `id`. No 8.12, os seis menus de operação são `<div class="CTATComboBox">` sem
 * identificador nenhum, mas o Envelope A os conhece como
 * `part1operatornumpulldownmenu` e companhia, porque esses nomes vêm das
 * Selections do `.brd`, que o pré-registro §3.1 já admite.
 *
 * O que este casamento USA: dois conjuntos de NOMES. O da tela, derivado da
 * estrutura do HTML, e o do Envelope A, que já era entregue ao agente antes
 * desta mudança. Nada do grafo do especialista entra aqui: não se olha aresta,
 * valor, ator nem ordem de solução. É comparação de string com sinônimo.
 *
 * O que ele NÃO faz: não inventa campo. Identificador do Envelope A que não
 * casar com nenhum widget sai em `naoCasados.doEnvelope`; widget da tela sem
 * correspondente sai em `naoCasados.daTela`. As duas listas são ACHADO, não
 * erro: elas dizem onde a tela e o grafo discordam sobre o que existe.
 */
export function alinharComEnvelope(modelo, idsDoEnvelope = []) {
  const disponiveis = new Set(idsDoEnvelope.map((s) => String(s)));
  const usados = new Set();
  const mapeamento = [];

  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const porNorm = new Map();
  for (const id of disponiveis) {
    const k = norm(id);
    if (!porNorm.has(k)) porNorm.set(k, id);
  }

  // (1) casamento direto: o widget tem id ou name que o Envelope A conhece.
  for (const c of modelo.campos) {
    for (const cand of [c.id, c.nome, c.chave]) {
      if (!cand) continue;
      const alvo = porNorm.get(norm(cand));
      if (alvo && !usados.has(alvo)) {
        usados.add(alvo);
        mapeamento.push({ daTela: c.chave, noEnvelope: alvo, como: "identificador" });
        c.chave = alvo;
        c.idNoEnvelope = alvo;
        break;
      }
    }
  }

  // (2) casamento por token com sinônimo, só para quem sobrou.
  const sobraram = modelo.campos.filter((c) => !c.idNoEnvelope);
  const restantes = [...disponiveis].filter((id) => !usados.has(id));
  for (const c of sobraram) {
    const grupos = tokensComSinonimo(c.chave, c.widget);
    if (!grupos.length) continue;
    let melhor = null;
    let melhorNota = 0;
    let empate = false;
    for (const id of restantes) {
      if (usados.has(id)) continue;
      const alvo = norm(id);
      const nota = grupos.filter((g) => g.some((t) => alvo.includes(t))).length / grupos.length;
      if (nota > melhorNota) {
        melhorNota = nota;
        melhor = id;
        empate = false;
      } else if (nota === melhorNota && nota > 0) empate = true;
    }
    // Exige casamento total dos grupos e ausência de empate: na dúvida, não casa.
    if (melhor && melhorNota === 1 && !empate) {
      usados.add(melhor);
      mapeamento.push({ daTela: c.chave, noEnvelope: melhor, como: "estrutura+sinonimo" });
      c.chave = melhor;
      c.idNoEnvelope = melhor;
    }
  }

  const naoCasados = {
    doEnvelope: [...disponiveis].filter((id) => !usados.has(id)),
    daTela: modelo.campos.filter((c) => !c.idNoEnvelope).map((c) => c.chave),
  };

  // Dependências, grupos e ordem citam chaves: renomeia junto.
  const renomeia = new Map(mapeamento.map((m) => [m.daTela, m.noEnvelope]));
  for (const c of modelo.campos) for (const d of c.dependeDe) d.de = renomeia.get(d.de) || d.de;
  for (const g of modelo.grupos) g.campos = g.campos.map((k) => renomeia.get(k) || k);
  const o = modelo.ordemDePreenchimento;
  o.niveis = o.niveis.map((n) => n.map((k) => renomeia.get(k) || k));
  o.sequencia = o.sequencia.map((k) => renomeia.get(k) || k);

  modelo.alinhamento = {
    casados: mapeamento.length,
    totalNoEnvelope: disponiveis.size,
    mapeamento,
    naoCasados,
    nota:
      "Casamento feito só entre NOMES: os da tela (derivados da estrutura do HTML) e os do " +
      "Envelope A (que já eram entregues ao agente). Nenhuma aresta, valor, ator ou ordem do " +
      "grafo do especialista foi consultada.",
  };
  return modelo;
}

/**
 * Quebra uma chave estrutural em grupos de sinônimos, para casar com o
 * vocabulário interno do CTAT. Cada grupo é uma alternativa: o candidato precisa
 * conter PELO MENOS UM termo de CADA grupo. Isso evita casar "denominador" com
 * um id de numerador só porque os dois contêm "total".
 */
function tokensComSinonimo(chave, widget) {
  const SINONIMOS = [
    [/^menu$|combobox/i, ["pulldown", "combo", "operator", "operation", "select", "menu"]],
    [/^numerador$/i, ["num", "numerator", "nume"]],
    [/^denominador$/i, ["denom", "denominator"]],
    [/^concluir$/i, ["done", "concluir", "finish"]],
    [/^confirmar$/i, ["submit", "ok"]],
  ];
  const partes = String(chave || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const grupos = [];
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    if (/^part$/.test(p) && /^\d+$/.test(partes[i + 1] || "")) {
      grupos.push([`part${partes[i + 1]}`]);
      i++;
      continue;
    }
    if (/^\d+$/.test(p)) continue; // número solto não discrimina
    const s = SINONIMOS.find(([re]) => re.test(p));
    grupos.push(s ? s[1] : [p]);
  }
  if (widget === "CTATComboBox" && !grupos.some((g) => g.includes("pulldown"))) {
    grupos.push(["pulldown", "combo", "operator", "operation", "select"]);
  }
  return grupos;
}
