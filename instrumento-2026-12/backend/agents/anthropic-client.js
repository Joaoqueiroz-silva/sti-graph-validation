/**
 * anthropic-client.js — chamada DIRETA à API da Anthropic, pelo SDK oficial.
 *
 * 2026-12-12 (validação CTAT, Emenda 7, E7.10). Até aqui todo modelo Claude do
 * pipeline passava pela OpenRouter. O experimento de validação precisa chamar
 * Haiku, Sonnet e Opus direto: o saldo é outro, e chamar direto tira a dúvida
 * sobre qual servidor respondeu.
 *
 * A classe tem a forma que `callLLM` espera de um cliente: `invoke(mensagens,
 * { signal })` que devolve `{ content }` com o texto da resposta. Nada além disso
 * é usado pelos agentes que passam por aqui.
 *
 * Três decisões que não são óbvias:
 *
 *   - `baseURL` é fixo. Ferramentas como o Claude Code exportam
 *     ANTHROPIC_BASE_URL apontando para o gateway delas, e o SDK usaria essa
 *     variável sozinho. Para apontar para outro endereço de propósito existe
 *     STI_ANTHROPIC_BASE_URL.
 *   - Não há `fallbacks`. A API oferece trocar de modelo quando o modelo pedido
 *     recusa; numa medição isso entregaria a resposta de OUTRO modelo com o nome
 *     deste. Recusa vira erro, com a categoria, e quem chama decide.
 *   - Não vai `temperature`. Opus 5.5 recusa o parâmetro, e Sonnet 5.5 e Haiku
 *     5.5 recusam qualquer valor fora do padrão.
 */

import Anthropic from "@anthropic-ai/sdk";
import { recordUsage } from "../lib/llm/cost-tracker.js";
import { logger } from "../lib/logger.js";

const BASE_URL = "https://api.anthropic.com";

/** O texto de uma mensagem do LangChain, seja string ou lista de blocos. */
function textoDe(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : String(content);
  return content
    .map((b) => (typeof b === "string" ? b : b?.type === "text" ? b.text || "" : ""))
    .join("");
}

/** "system" | "human" | "ai", venha de uma mensagem do LangChain ou de um objeto simples. */
function papelDe(m) {
  return m?.getType?.() ?? m?._getType?.() ?? m?.role ?? m?.type ?? "human";
}

export class ChatAnthropicDireto {
  /**
   * @param {object} o
   * @param {string} o.model          id da API, por exemplo "claude-haiku-5-5"
   * @param {number} [o.maxTokens]    teto de saída (raciocínio incluído)
   * @param {string} [o.effort]       "low" | "medium" | "high" | "xhigh" | "max"
   * @param {number} [o.timeoutMs]    tempo limite de cada chamada
   * @param {number} [o.maxRetries]   novas tentativas do SDK (rede, 429, 5xx)
   * @param {string} [o.apiKey]
   * @param {string} [o.agent]        rótulo para o registro de uso
   * @param {object} [o.client]       cliente injetado, só para teste
   */
  constructor({ model, maxTokens, effort, timeoutMs, maxRetries, apiKey, agent, client } = {}) {
    if (!model) throw new Error("ChatAnthropicDireto: falta o modelo");
    this.model = model;
    this.maxTokens = maxTokens ?? 16000;
    this.effort = effort || null;
    this.timeoutMs = timeoutMs || null;
    this.agent = agent || "pipeline-core";
    this.client =
      client ||
      new Anthropic({
        apiKey,
        authToken: null,
        baseURL: process.env.STI_ANTHROPIC_BASE_URL || BASE_URL,
        ...(Number.isFinite(maxRetries) ? { maxRetries } : {}),
      });
  }

  /** O corpo da requisição para uma lista de mensagens. Separado para ser testado sem rede. */
  parametros(mensagens) {
    const system = [];
    const messages = [];
    for (const m of mensagens) {
      const papel = papelDe(m);
      const texto = textoDe(m.content);
      if (papel === "system") {
        const cache = m.additional_kwargs?.cache_control;
        system.push({ type: "text", text: texto, ...(cache ? { cache_control: cache } : {}) });
      } else {
        messages.push({
          role: papel === "ai" || papel === "assistant" ? "assistant" : "user",
          content: texto,
        });
      }
    }
    return {
      model: this.model,
      max_tokens: this.maxTokens,
      // Raciocínio adaptativo é o único modo que os três modelos atuais aceitam
      // (Opus 5.5 e Sonnet 5.5 recusam desligar). A profundidade é o `effort`.
      thinking: { type: "adaptive" },
      ...(this.effort ? { output_config: { effort: this.effort } } : {}),
      ...(system.length ? { system } : {}),
      messages,
    };
  }

  async invoke(mensagens, opcoes = {}) {
    // Em fluxo: com 24 mil tokens de saída e raciocínio, uma resposta inteira de
    // uma vez pode passar do tempo limite de HTTP.
    const stream = this.client.messages.stream(this.parametros(mensagens), {
      ...(opcoes.signal ? { signal: opcoes.signal } : {}),
      ...(this.timeoutMs ? { timeout: this.timeoutMs } : {}),
    });
    const resposta = await stream.finalMessage();

    const uso = resposta.usage || {};
    // A entrada cobrada inclui o que foi lido e escrito no cache. O custo
    // estimado trata tudo como entrada normal, então erra para cima quando há
    // leitura de cache; os números crus vão no registro.
    const entrada =
      (uso.input_tokens || 0) +
      (uso.cache_creation_input_tokens || 0) +
      (uso.cache_read_input_tokens || 0);
    recordUsage({
      model: this.model,
      promptTokens: entrada,
      completionTokens: uso.output_tokens || 0,
      agent: this.agent,
    });
    logger.debug(
      {
        module: "anthropic-direto",
        model: this.model,
        stopReason: resposta.stop_reason,
        cacheLido: uso.cache_read_input_tokens || 0,
        cacheEscrito: uso.cache_creation_input_tokens || 0,
      },
      "Resposta da Anthropic"
    );

    if (resposta.stop_reason === "refusal") {
      const categoria = resposta.stop_details?.category || "sem categoria";
      throw new Error(`REFUSAL: o modelo ${this.model} recusou a requisição (${categoria})`);
    }
    const texto = (resposta.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("");
    return { content: texto, stop_reason: resposta.stop_reason, usage: uso };
  }
}
