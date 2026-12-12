/**
 * Régua de FORMATO DE RESPOSTA, compartilhada entre a pipeline e o auditor.
 *
 * 2026-08-02 (auditoria): a pipeline vinha aceitando `wrongAnswer` preenchido com
 * a DESCRIÇÃO do erro em vez da resposta errada que o aluno digitaria:
 *
 *   expectedAnswer: "12,75"
 *   wrongAnswer:    "Resultado desalinhado em ordens de grandeza na coluna decimal"
 *   wrongAnswer:    "Comparou apenas R$ {B} com R$ {A}"
 *
 * O diagnóstico só dispara se a string literal for submetida, o que nenhum aluno
 * faz — então o STI carregava um catálogo de misconceptions que na prática nunca
 * diagnosticava nada. Pior: uma sonda de runtime ingênua APROVA esses casos, porque
 * submeter a própria string sempre casa.
 *
 * A raiz é conhecida e não tem conserto programático: os seeds do agente 2 são
 * templates com slots {A}..{E}, e o problema materializado é REESCRITO pelo LLM
 * (o cenário muda de "cadernos e canetas" para "farinha e leite"), sem mapa de
 * bindings. Não dá para resolver {B} depois do fato. O que dá é não deixar o
 * diagnóstico morto entrar no grafo, e MEDIR quanto disso a geração produziu —
 * o padrão que o CLAUDE.md prescreve para compliance estocástica de prompt:
 * regra forte no prompt do worker MAIS medição no gate.
 *
 * Este módulo é a única definição da régua, de propósito: o auditor precisa medir
 * exatamente aquilo que o compilador impõe.
 */

const UNIDADES =
  /r\$|\breais?\b|\bcentavos?\b|%|°|\bcm\b|\bmm\b|\bm\b|\bkm\b|\bg\b|\bkg\b|\bl\b|\bml\b|\bh\b|\bmin\b|\bs\b/g;

export function normalizeShapeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function contaPalavras(value) {
  return normalizeShapeText(value).split(/\s+/).filter(Boolean).length;
}

/** Um valor que o aluno digitaria num campo numérico, com ou sem unidade. */
export function isNumericAnswer(value) {
  const limpo = normalizeShapeText(value).replace(UNIDADES, "").trim();
  return limpo !== "" && /^[+-]?\d[\d.,\s]*$/.test(limpo);
}

/**
 * Devolve o motivo pelo qual `wrongAnswer` não tem o formato de uma resposta ao
 * mesmo passo que espera `expectedAnswer`, ou null quando está alinhado.
 *
 * A régua é RELATIVA ao gabarito: uma sequência de ordenação tem muitas palavras
 * e é legítima quando o gabarito também é uma sequência; a mesma cadeia é prosa
 * quando o gabarito é "12,75".
 */
export function answerShapeMismatch(wrongAnswer, expectedAnswer) {
  const wrong = String(wrongAnswer ?? "").trim();
  const expected = String(expectedAnswer ?? "").trim();
  if (!wrong || !expected) return null;

  if (isNumericAnswer(expected) && !isNumericAnswer(wrong)) {
    return "o gabarito é um valor numérico, mas o erro previsto não é um valor que o aluno digitaria";
  }

  const teto = Math.max(6, contaPalavras(expected) * 2);
  if (contaPalavras(wrong) > teto) {
    return "o erro previsto é uma descrição em prosa, não uma resposta que o aluno produziria";
  }

  return null;
}

/** Atalho booleano para os guards da pipeline. */
export function isAnswerShaped(wrongAnswer, expectedAnswer) {
  return answerShapeMismatch(wrongAnswer, expectedAnswer) == null;
}

/**
 * O aluno consegue DIGITAR este gabarito?
 *
 * 2026-08-02 (auditoria de interface): a pipeline decide a resposta antes da
 * interface, então o agente 6 às vezes escreve uma pergunta dissertativa e o
 * passo cai num campo de texto livre com um gabarito impossível de produzir:
 *
 *   "S₀ = 15 km e S = 96 km"  (expressão a transcrever)
 *   "Afastou os cafeicultores escravistas e retirou a sustentação..." (frase)
 *
 * Ninguém digita isso caractere a caractere. Quando o gabarito não é digitável,
 * a resposta tem que ser SELECIONADA ou MONTADA — que é o que o CTAT faz.
 *
 * Devolve o motivo da impossibilidade, ou null quando o gabarito é digitável.
 */
export function typedAnswerObstacle(expectedAnswer, { maxPalavras = 5 } = {}) {
  const expected = String(expectedAnswer ?? "").trim();
  if (!expected) return null;

  const n = normalizeShapeText(expected).split(/\s+/).filter(Boolean).length;
  // A expressão transcrita é o diagnóstico MAIS específico: checa antes, senão
  // "S₀ = 15 km e S = 96 km" (8 palavras) seria reportado só como dissertativo.
  if (/[=:]/.test(expected) && /\d/.test(expected) && n > 2) {
    return "o gabarito é uma expressão a ser transcrita: o aluno teria de acertar a formatação exata do autor";
  }
  // 2026-08-04: a régua contava PALAVRAS e por isso era cega para identificador
  // interno. O STI "Exploradores do Tempo Potiguar" entregou ao aluno um campo
  // de texto pedindo
  // "marco_touros-litoral_touros,marco_touros-posse_portuguesa": sem um único
  // espaço, contava como UMA palavra e passava como digitável. Ninguém digita um
  // slug com underscore, e no conteúdo escolar em português ele nunca é resposta
  // legítima — é sempre id que vazou do sistema.
  //
  // Medido nos tutores publicados: 3 de 757 passos de digitação (0,4%), os três
  // genuinamente irrespondíveis. Quem age sobre isto é o reparo do final-gate
  // (RULE 1b), que tenta seleção antes de qualquer rejeição.
  if (/[a-zA-Z]_|_[a-zA-Z]/.test(expected)) {
    return "o gabarito é um identificador interno (underscore): o aluno teria de digitar um id do sistema";
  }
  if (n > maxPalavras) {
    return `o gabarito tem ${n} palavras: é uma resposta dissertativa, não um valor que o aluno digita`;
  }
  return null;
}

/** Atalho booleano. */
export function isTypableAnswer(expectedAnswer, opts) {
  return typedAnswerObstacle(expectedAnswer, opts) == null;
}

/**
 * Avalia expressão aritmética escolar com segurança (sem acesso a escopo).
 * Vive aqui, e não no fact-checker, porque tanto o verificador quanto o
 * normalizador de passo quanto o auditor precisam dela, e nenhum deles deveria
 * importar a pilha de LLM para fazer uma conta. O fact-checker a reexporta.
 */
export function evalArithmeticSafe(raw) {
  const s = String(raw ?? "")
    .replace(/,/g, ".")
    .replace(/×/g, "*")
    .replace(/(\d)\s*[xX]\s*(\d)/g, "$1*$2")
    .replace(/÷/g, "/")
    .trim();
  if (!s || !/\d/.test(s) || !/^[\d\s+\-*/().]+$/.test(s)) return null;
  try {
    const v = Function(`"use strict"; return (${s});`)();
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// RECEITA × VALOR
// ═══════════════════════════════════════════════════════════════════════════
/**
 * 2026-08-23 (diagnóstico Q3a contra o corpus CTAT): o agente-aluno às vezes
 * escreve a CONTA no lugar do RESULTADO dela. Colhidos em corridas reais do
 * domínio 8.12: "(25 / 5000) * 100", "84 / 175 * 100", "1.2 * 100". O campo da
 * tela é numérico; nenhum aluno digita a expressão, e nenhuma âncora do
 * especialista casa com ela. O passo existe, ocupa um estado do grafo e não
 * vale nada.
 *
 * A armadilha é a fração isolada: "1/4" É o valor que o aluno digita num campo
 * de fração, e avaliá-la para 0.25 estragaria o certo para consertar o errado.
 * Por isso a régua só age sobre RECEITA — expressão com parêntese, com
 * multiplicação, com soma/subtração entre números, ou com mais de uma divisão.
 * Número solto e fração solta passam intactos, e texto de qualquer disciplina
 * também.
 *
 * Isto é a metade DETERMINÍSTICA do padrão do CLAUDE.md (gotcha 4). A outra
 * metade é a regra forte no prompt do agente 3a, que manda escrever o valor
 * calculado do campo; esta função é a rede embaixo, para quando a regra falhar.
 */
export function resolverReceita(raw) {
  if (typeof raw !== "string") return raw;
  const s = raw
    .trim()
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/(\d)\s*[xX]\s*(\d)/g, "$1*$2");
  if (!s || !/^[\d\s+\-*/().,]+$/.test(s)) return raw;

  const numeros = s.match(/\d+(?:[.,]\d+)?/g) || [];
  if (numeros.length < 2) return raw; // número solto, ou nada computável

  // 2026-08-23 (auditoria, mesmo dia em que esta função entrou): SEPARADOR DE
  // MILHAR. Em português "1.500" é mil e quinhentos, e `evalArithmeticSafe`
  // normaliza vírgula para ponto e lê ponto como decimal — então "1.500 * 2"
  // virava "3" em vez de "3000", e "200.000 + 5.000" virava "205" em vez de
  // "205000". Um separador de milhar é indistinguível de um decimal sem saber a
  // convenção do texto, e esta função é uma REDE DE SEGURANÇA: na dúvida ela
  // devolve o original em vez de arriscar um valor errado. Ponto ou vírgula
  // seguidos de exatamente três dígitos é o padrão de milhar; havendo isso em
  // qualquer número da expressão, não avalia.
  if (/\d[.,]\d{3}(?!\d)/.test(s)) return raw;

  // Valores que o aluno digita como estão: fração simples e número decimal.
  if (!/÷/.test(raw) && /^-?\d+\s*\/\s*\d+$/.test(s)) return raw;
  if (/^-?\d+[.,]\d+$/.test(s)) return raw;

  // O símbolo original carrega a intenção: quem escreve fração escreve "100/8";
  // quem escreve operação escreve "100 ÷ 8". O ÷ nunca é notação de fração.
  const divisaoExplicita = /÷/.test(raw);
  const temParentese = /[()]/.test(s);
  const temMultiplicacao = /\*/.test(s);
  // "-" entre dois números é operação; "-" no início é sinal.
  const temSomaOuSubtracao = /\d\s*[+\-]\s*\d/.test(s);
  const divisoes = (s.match(/\//g) || []).length;
  const ehReceita =
    temParentese || temMultiplicacao || temSomaOuSubtracao || divisoes > 1 || divisaoExplicita;
  if (!ehReceita) return raw;

  const v = evalArithmeticSafe(s);
  if (v === null) return raw;
  // Corta o ruído binário: "139.99999999999997" é 140 no campo do aluno.
  return String(Math.round(v * 1e9) / 1e9);
}

/**
 * Medição do que a geração produziu, para o gate e para a telemetria. Sem
 * contador, "o agente passou a calcular" é opinião.
 *
 * valores  = o passo carrega um valor (número, fração, ou palavra curta que é
 *            escolha de menu)
 * receitas = o passo carrega a conta em vez do resultado
 * frases   = o passo carrega prosa descrevendo a ação
 */
export function medirValoresDePasso(passos) {
  const vazio = { total: 0, receitas: 0, frases: 0, valores: 0 };
  if (!Array.isArray(passos) || !passos.length) return vazio;
  let receitas = 0,
    frases = 0,
    valores = 0;
  for (const p of passos) {
    const bruto = String(p?.result ?? p?.expectedAnswer ?? "").trim();
    if (!bruto) continue;
    if (resolverReceita(bruto) !== bruto) {
      receitas++;
      continue;
    }
    // frase = prosa descrevendo a ação, não valor digitável
    if (typedAnswerObstacle(bruto)) frases++;
    else valores++;
  }
  return { total: receitas + frases + valores, receitas, frases, valores };
}
