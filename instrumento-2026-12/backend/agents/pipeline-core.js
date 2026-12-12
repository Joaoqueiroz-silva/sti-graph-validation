/**
 * agents/pipeline-core.js — ADAPTADOR PÚBLICO (não é espelho da plataforma).
 *
 * Na plataforma este arquivo é a infraestrutura de acesso a modelo de todos os
 * agentes: vários provedores, contingência entre eles, contas de usuário. Nada
 * disso é do experimento, e não está publicado. O que o instrumento usa dele
 * cabe em seis funções, e este adaptador as oferece com o mesmo contrato:
 *
 *   createLLM(cfg)            cliente de um modelo, pela OpenRouter ou direto na
 *                             Anthropic
 *   callLLM(llm, sys, user)   uma chamada, com tempo limite duro
 *   extractJson(texto)        ESPELHADO de extract-json.js, byte a byte
 *   getAgentConfig(chave)     a configuração de um agente (adaptador ao lado)
 *   getFallbacks(sessao)      sempre vazio (ver abaixo)
 *   resetFallbackSignals()    não faz nada
 *
 * O que é IGUAL ao que rodou em 12/12/2026:
 *
 *   - os parâmetros de cada requisição: modelo, teto de saída, temperatura do
 *     agente, nível de raciocínio (`reasoning: {effort}` na OpenRouter,
 *     `output_config.effort` na Anthropic) e a omissão da temperatura para quem
 *     não a aceita. O teste `instrumento-2026-12.adaptadores.test.mjs` confere a
 *     configuração efetiva de cada modelo contra a que o código da plataforma
 *     produziu;
 *   - o cliente da Anthropic: é o `anthropic-client.js` espelhado;
 *   - a leitura do JSON e a recuperação de resposta truncada (`extract-json.js`);
 *   - o tempo limite duro por chamada, com o piso do contexto da requisição.
 *
 * O que é DIFERENTE, e por quê:
 *
 *   - NÃO HÁ MODELO RESERVA. Na plataforma, uma chamada que falha é refeita num
 *     modelo de contingência; o instrumento detecta isso (`getFallbacks`) e
 *     descarta a réplica, porque a resposta não é do modelo medido. Aqui a falha
 *     simplesmente sobe como erro, e o instrumento trata a réplica como falha e
 *     a refaz. O efeito sobre os dados é o mesmo: nenhuma resposta de outro
 *     modelo entra na medida;
 *   - a chamada pela OpenRouter usa `fetch` direto, e não a biblioteca LangChain.
 *     O corpo da requisição é o mesmo; cabeçalhos de identificação do cliente
 *     mudam, o que não afeta a resposta do modelo;
 *   - só existem dois provedores, os da rodada: `openrouter` e `anthropic`.
 *
 * Este adaptador NÃO foi o código que gerou os dados publicados. Ele existe para
 * que a geração possa ser repetida sem a infraestrutura privada.
 */

import { ChatAnthropicDireto } from "./anthropic-client.js";
import { extractJson, snapshotAutoRecover } from "./extract-json.js";
import { getAgentConfig, REGISTRY_HASH } from "./config/agent-registry.js";
import { getRequestContext } from "./config/request-context.js";
import { logger } from "../lib/logger.js";
import { recordUsage } from "../lib/llm/cost-tracker.js";

// Os mesmos padrões da plataforma.
const LLM_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 90_000;
const LLM_MAX_RETRIES = Number(process.env.LLM_MAX_RETRIES) || 2;
const HARD_TIMEOUT_MS = Number(process.env.STI_LLM_HARD_TIMEOUT_MS) || 75_000;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

/** O texto de uma mensagem, seja string ou lista de blocos. */
function textoDe(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : String(content);
  return content.map((b) => (typeof b === "string" ? b : b?.type === "text" ? b.text || "" : "")).join("");
}
const papelDe = (m) => m?.getType?.() ?? m?._getType?.() ?? m?.role ?? m?.type ?? "human";

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Cliente da OpenRouter com a forma que `callLLM` espera: `invoke(mensagens,
 * { signal })` que devolve `{ content }`.
 */
export class ChatOpenRouterPublico {
  constructor({ model, temperature, maxTokens, timeoutMs, maxRetries, apiKey, modelKwargs, agent, fetchImpl } = {}) {
    if (!model) throw new Error("ChatOpenRouterPublico: falta o modelo");
    this.model = model;
    this.temperature = temperature;
    this.maxTokens = maxTokens;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.apiKey = apiKey;
    this.modelKwargs = modelKwargs || null;
    this.agent = agent || "pipeline-core";
    this.fetch = fetchImpl || globalThis.fetch;
  }

  /**
   * O corpo da requisição. `modelKwargs` entra por último, como na plataforma:
   * é por ele que o experimento fixa o nível de raciocínio e, com
   * `temperature: undefined`, tira a temperatura de quem não a aceita (o JSON
   * omite chave com valor indefinido).
   */
  corpo(mensagens) {
    return {
      model: this.model,
      messages: mensagens.map((m) => {
        const papel = papelDe(m);
        return {
          role: papel === "system" ? "system" : papel === "ai" || papel === "assistant" ? "assistant" : "user",
          content: textoDe(m.content),
        };
      }),
      max_tokens: this.maxTokens,
      temperature: this.temperature,
      stream: false,
      ...(this.modelKwargs || {}),
    };
  }

  async invoke(mensagens, opcoes = {}) {
    const corpo = JSON.stringify(this.corpo(mensagens));
    let ultimoErro;
    for (let tentativa = 0; tentativa <= this.maxRetries; tentativa++) {
      if (opcoes.signal?.aborted) throw opcoes.signal.reason || new Error("abortado");
      const limite = AbortSignal.timeout(this.timeoutMs);
      const sinal = opcoes.signal ? AbortSignal.any([opcoes.signal, limite]) : limite;
      try {
        const r = await this.fetch(OPENROUTER_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            "X-Title": "sti-graph-validation",
          },
          body: corpo,
          signal: sinal,
        });
        if (!r.ok) {
          const texto = await r.text().catch(() => "");
          const erro = new Error(`OpenRouter respondeu ${r.status}: ${texto.slice(0, 300)}`);
          // 408, 429 e 5xx valem nova tentativa; o resto é erro do pedido.
          if (r.status === 408 || r.status === 429 || r.status >= 500) {
            ultimoErro = erro;
            await dormir(Math.min(1000 * 2 ** tentativa, 8000));
            continue;
          }
          throw erro;
        }
        const dados = await r.json();
        if (dados?.error) throw new Error(`OpenRouter: ${dados.error.message || JSON.stringify(dados.error)}`);
        const uso = dados?.usage || {};
        recordUsage({
          model: this.model,
          promptTokens: uso.prompt_tokens || 0,
          completionTokens: uso.completion_tokens || 0,
          agent: this.agent,
        });
        return { content: textoDe(dados?.choices?.[0]?.message?.content), usage: uso };
      } catch (err) {
        if (opcoes.signal?.aborted) throw err;
        ultimoErro = err;
        if (tentativa === this.maxRetries || /respondeu 4\d\d/.test(err.message)) throw err;
        await dormir(Math.min(1000 * 2 ** tentativa, 8000));
      }
    }
    throw ultimoErro;
  }
}

function marcar(llm, provider, model, opts) {
  llm._stiProvider = provider;
  llm._stiModel = model;
  const t = Number(opts.timeoutMs ?? opts.timeout ?? 0);
  llm._stiHardTimeoutMs = Number.isFinite(t) && t > 0 ? t : null;
  return llm;
}

export function createLLM(opts = {}) {
  const provider = opts.provider || "openrouter";

  if (provider === "anthropic") {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error(
        "provider 'anthropic' pedido sem ANTHROPIC_API_KEY. Não há contingência para este provedor."
      );
    }
    return marcar(
      new ChatAnthropicDireto({
        model: opts.model,
        maxTokens: opts.maxTokens ?? 16000,
        effort: opts.effort,
        timeoutMs: opts.timeoutMs ?? opts.timeout ?? LLM_TIMEOUT_MS,
        maxRetries: opts.maxRetries ?? LLM_MAX_RETRIES,
        apiKey: process.env.ANTHROPIC_API_KEY,
        agent: opts.agent || opts.agentKey,
      }),
      "anthropic",
      opts.model,
      opts
    );
  }

  if (provider === "openrouter") {
    if (!process.env.OPENROUTER_API_KEY) {
      throw new Error("provider 'openrouter' pedido sem OPENROUTER_API_KEY. Não há contingência no adaptador público.");
    }
    if (!opts.model) throw new Error("createLLM: falta o modelo");
    return marcar(
      new ChatOpenRouterPublico({
        model: opts.model,
        temperature: opts.temperature ?? 0.7,
        maxTokens: opts.maxTokens ?? 8000,
        timeoutMs: opts.timeoutMs ?? opts.timeout ?? LLM_TIMEOUT_MS,
        maxRetries: opts.maxRetries ?? LLM_MAX_RETRIES,
        apiKey: process.env.OPENROUTER_API_KEY,
        modelKwargs: opts.modelKwargs,
        agent: opts.agent || opts.agentKey,
        fetchImpl: opts.fetchImpl,
      }),
      "openrouter",
      opts.model,
      opts
    );
  }

  throw new Error(
    `provedor '${provider}' não existe no adaptador público. A rodada de 12/12/2026 usou 'openrouter' e 'anthropic'.`
  );
}

/** Tempo limite duro: aborta a chamada e rejeita, como na plataforma. */
async function comLimiteDuro(invocar, ms, rotulo) {
  const controle = new AbortController();
  const operacao = Promise.resolve().then(() => invocar(controle.signal));
  let relogio;
  try {
    return await Promise.race([
      operacao,
      new Promise((_, rejeitar) => {
        relogio = setTimeout(() => {
          const erro = new Error(`HARD_TIMEOUT_${ms}ms:${rotulo}`);
          erro.name = "AbortError";
          controle.abort(erro);
          rejeitar(erro);
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(relogio);
    operacao.catch(() => {});
  }
}

export function hardTimeoutForLLM() {
  return HARD_TIMEOUT_MS;
}

/**
 * Uma chamada. A mensagem de sistema leva a marca de cache, que o cliente da
 * Anthropic usa e o da OpenRouter ignora. Corpo vazio é erro. Qualquer falha
 * SOBE: não há segunda chamada em outro modelo.
 */
export async function callLLM(llm, system, user, meta = {}) {
  const agent = meta.agent || "unknown";
  const pisoMs = Number(getRequestContext().hardTimeoutFloorMs) || 0;
  const limite = Math.max(Number(meta.hardTimeoutMs) || hardTimeoutForLLM(llm), pisoMs);
  const mensagens = [
    { role: "system", content: system, additional_kwargs: { cache_control: { type: "ephemeral" } } },
    { role: "user", content: user },
  ];
  try {
    const res = await comLimiteDuro((signal) => llm.invoke(mensagens, { signal }), limite, agent);
    const content = typeof res.content === "string" ? res.content : JSON.stringify(res.content);
    if (!content || content.trim().length === 0) {
      throw new Error("EMPTY_BODY: provider retornou 200 com corpo vazio");
    }
    return content;
  } catch (err) {
    logger.error({ module: "call-llm", agent, phase: "primary-fail", err: err.message }, "Primary failed");
    throw err;
  }
}

/** Não há modelo reserva neste adaptador: nunca há o que reportar. */
export function getFallbacks() {
  return [];
}
export function hadAnyFallback() {
  return false;
}
export function resetFallbackSignals() {}

export { extractJson, snapshotAutoRecover, getAgentConfig, REGISTRY_HASH };
