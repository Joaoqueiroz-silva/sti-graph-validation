/**
 * extract-json.js — do texto de um modelo para o objeto JSON, com recuperação de
 * resposta truncada.
 *
 * 2026-12-12 (validação CTAT, Emenda 8): saiu de pipeline-core.js SEM mudar uma
 * linha da função. O motivo é a replicação do experimento de validação: o que
 * esta função recupera de uma resposta cortada entra na medida (na rodada de
 * 12/12/2026, 18% das respostas do Qwen4 bateram no teto de saída), então ela
 * precisa ir ao repositório público idêntica à que rodou. O resto de
 * pipeline-core.js é infraestrutura de acesso a modelo e não vai.
 *
 * pipeline-core.js reexporta `extractJson` e `snapshotAutoRecover`: quem importa
 * de lá continua funcionando.
 */

import { getRequestContext, hasRequestContext } from "./config/request-context.js";
import { logger } from "../lib/logger.js";

let _autoRecoverGlobalCount = 0;
export function snapshotAutoRecover() {
  return hasRequestContext() ? getRequestContext().autoRecoverCount : _autoRecoverGlobalCount;
}

/**
 * @param {string} text
 * @param {{recuperarParcial?: boolean}} [opts]
 *   `recuperarParcial` permite devolver o PREFIXO válido de um JSON truncado,
 *   cortado no último elemento completo. É opt-in de propósito: a decisão E10 do
 *   time (ver extract-json.test.js) é que artefato de tutor truncado deve FALHAR
 *   ALTO, porque as camadas de cima fazem retry e entregar STI parcial ao aluno é
 *   pior do que não entregar. Isso continua valendo.
 *
 *   Onde o payload é um TRACE de agente-aluno, e não um artefato entregável, a
 *   conta se inverte: não há retry, e um caminho com seis passos vale muito mais
 *   do que um erro de parse. Medido em 22/08 na campanha do 8.12, com traces mais
 *   longos depois da inversão de ordem: traces 60% a 90% completos viravam zero.
 */
export function extractJson(text, opts = {}) {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const m = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = m ? m[1].trim() : cleaned;
  const i = raw.indexOf("{");
  if (i === -1)
    throw new Error(
      "Failed to parse JSON from LLM response (no opening brace): " + raw.slice(0, 200)
    );
  const s = raw.substring(i);
  // Try as-is first (full string from first {)
  try {
    return JSON.parse(s);
  } catch {}
  // Truncate to last }
  const j = s.lastIndexOf("}");
  if (j > 0) {
    const sTrunc = s.substring(0, j + 1);
    try {
      return JSON.parse(sTrunc);
    } catch {}
    // Common cleanups
    const sClean = sTrunc
      .replace(/,\s*}/g, "}")
      .replace(/,\s*]/g, "]")
      .replace(/([{,]\s*)(\w+):/g, '$1"$2":')
      .replace(/:\s*'([^']*)'/g, ': "$1"')
      .replace(/\\n/g, " ")
      .replace(/[\x00-\x1f]/g, " ");
    try {
      return JSON.parse(sClean);
    } catch {}
    // O(n^2) scan removed — lastSafeCut logic below will handle truncated JSON more efficiently
  }
  // V8.2 LAST RESORT: JSON truncado (Sonnet bateu no maxTokens). Tenta auto-completar
  // fechando braces/brackets pendentes.
  //
  // 2026-08-03: aqui existia um primeiro laço que percorria a string inteira contando
  // `openBrace`/`openBracket` e calculando `safe` — e NADA disso era lido depois. O laço
  // de baixo reseta `inStr`/`escNext` e recomputa o que precisa com `depth`. Era um passe
  // O(n) completo sobre a saída do LLM sem efeito nenhum, órfão do refactor que removeu o
  // scan O(n^2) (ver comentário acima). Removido: mesmo resultado, uma varredura a menos.
  let inStr = false;
  let escNext = false;
  // Cut at the last complete element (last , outside strings) to avoid partial entries
  let lastSafeCut = -1;
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (escNext) {
      escNext = false;
      continue;
    }
    if (ch === "\\") {
      escNext = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") depth--;
    else if (ch === "," && depth >= 1) lastSafeCut = k;
  }
  if (lastSafeCut > 0) {
    let candidate = s.substring(0, lastSafeCut);
    // Recount for this prefix
    let ob = 0,
      obk = 0;
    let inS = false,
      esc = false;
    for (let k = 0; k < candidate.length; k++) {
      const ch = candidate[k];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === "\\") {
        esc = true;
        continue;
      }
      if (ch === '"') {
        inS = !inS;
        continue;
      }
      if (inS) continue;
      if (ch === "{") ob++;
      else if (ch === "}") ob--;
      else if (ch === "[") obk++;
      else if (ch === "]") obk--;
    }
    // Auto-close pending brackets/braces (close brackets first, then braces)
    for (let k = 0; k < obk; k++) candidate += "]";
    for (let k = 0; k < ob; k++) candidate += "}";
    try {
      const parsed = JSON.parse(candidate);
      logger.warn(
        { module: "extract-json", phase: "auto-recover", braces: ob, brackets: obk },
        "Auto-recovered truncated JSON — maxTokens insuficiente, cache será bloqueado"
      );
      _autoRecoverGlobalCount++;
      if (hasRequestContext()) {
        const store = getRequestContext();
        store.autoRecoverCount = (store.autoRecoverCount || 0) + 1;
      }
      return parsed;
    } catch (e) {
      logger.error(
        { module: "extract-json", phase: "auto-recover-fail", err: e.message },
        "Auto-recover failed"
      );
    }
  }
  // 2026-08-22: recuperação por ÚLTIMO ELEMENTO COMPLETO.
  //
  // A tentativa acima corta na última vírgula fora de string. O problema é que
  // essa vírgula quase sempre está DENTRO de um objeto, separando propriedades:
  // o corte deixa `{ "step": 6, "action": "..." ,` e fechar chaves ali produz
  // vírgula pendente, que não parseia. Medido em 22/08 contra as três formas de
  // truncamento reais do agente 3a: nenhuma era recuperada, e traces 60% a 90%
  // completos viravam zero.
  //
  // Aqui o corte é no último ponto em que um CONTAINER FECHOU — o fim de um
  // passo inteiro, de um erro inteiro — e só então os containers ainda abertos
  // são fechados. O que sobra é o prefixo válido do que o modelo alcançou a
  // escrever, que é exatamente o que interessa: um caminho com 6 passos vale
  // muito mais do que um erro de parse.
  if (opts.recuperarParcial) {
    const pilha = [];
    let ultimoCompleto = -1;
    let pilhaNoCorte = null;
    let dentro = false;
    let escapa = false;
    for (let k = 0; k < s.length; k++) {
      const ch = s[k];
      if (escapa) {
        escapa = false;
        continue;
      }
      if (ch === "\\") {
        escapa = true;
        continue;
      }
      if (ch === '"') {
        dentro = !dentro;
        continue;
      }
      if (dentro) continue;
      if (ch === "{" || ch === "[") pilha.push(ch);
      else if (ch === "}" || ch === "]") {
        pilha.pop();
        // Só serve como ponto de corte se ainda estamos DENTRO da raiz: fechar
        // aqui e completar o resto produz um objeto, não um fragmento solto.
        if (pilha.length >= 1) {
          ultimoCompleto = k;
          pilhaNoCorte = [...pilha];
        }
      }
    }
    if (ultimoCompleto > 0 && pilhaNoCorte) {
      let cand = s.substring(0, ultimoCompleto + 1);
      for (let k = pilhaNoCorte.length - 1; k >= 0; k--) {
        cand += pilhaNoCorte[k] === "[" ? "]" : "}";
      }
      try {
        const parsed = JSON.parse(cand);
        // Dois casos MUITO diferentes chegam aqui, e confundi-los custa tempo:
        //  - `truncado`: o modelo bateu no limite e parou no meio; o descarte é
        //    pequeno e representa trabalho perdido de verdade;
        //  - `divagou`: o modelo FECHOU o objeto e continuou escrevendo depois
        //    (prosa, um segundo objeto, repetição em loop). O descarte é enorme e
        //    não é perda nenhuma — é lixo depois da resposta. O
        //    `lastIndexOf("}")` lá de cima não pega este caso porque a última
        //    chave do texto está na divagação, não na resposta.
        const fechouSozinho = pilhaNoCorte.length === 0;
        const descartado = s.length - ultimoCompleto - 1;
        logger.warn(
          {
            module: "extract-json",
            phase: "auto-recover-elemento",
            caso: fechouSozinho ? "divagou-apos-fechar" : "truncado",
            aproveitado: cand.length,
            descartado,
          },
          fechouSozinho
            ? "Resposta válida seguida de texto extra — o extra foi ignorado"
            : "JSON truncado recuperado até o último elemento completo — maxTokens insuficiente, cache será bloqueado"
        );
        _autoRecoverGlobalCount++;
        if (hasRequestContext()) {
          const store = getRequestContext();
          store.autoRecoverCount = (store.autoRecoverCount || 0) + 1;
        }
        return parsed;
      } catch (e) {
        logger.error(
          { module: "extract-json", phase: "auto-recover-elemento-fail", err: e.message },
          "Recuperação por último elemento completo falhou"
        );
      }
    }
  }

  // Log mais do JSON pra debug futuro
  logger.error(
    { module: "extract-json", phase: "full-fail", rawHead: raw.slice(0, 1500) },
    "Full input parse failed"
  );
  throw new Error("Failed to parse JSON from LLM response (truncated?): " + raw.slice(0, 300));
}
