/**
 * lib/llm/cost-tracker.js — ADAPTADOR PÚBLICO (não é espelho da plataforma).
 *
 * Soma os tokens de cada chamada e estima o custo pela tabela de preços. Os
 * preços são os do catálogo da OpenRouter e da Anthropic lidos em 12/12/2026,
 * em dólar por MIL tokens, os mesmos que o instrumento usou para estimar a
 * rodada. O custo que a rodada reporta como COBRADO não sai daqui: sai do que o
 * provedor informa sobre a chave.
 */
const PRECO_POR_MIL = {
  "openai/gpt-6-luna": { prompt: 0.0001, completion: 0.0005 },
  "anthropic/claude-haiku-5.5": { prompt: 0.0001, completion: 0.0005 },
  "qwen/qwen4-35b-a3b": { prompt: 0.000024, completion: 0.000144 },
  "google/gemma-4-26b-a4b-it": { prompt: 0.0000675, completion: 0.0002025 },
  "anthropic/claude-opus-5.5": { prompt: 0.004, completion: 0.02 },
  "google/gemini-4-neon": { prompt: 0.003, completion: 0.015 },
  "z-ai/glm-4.5": { prompt: 0.0006, completion: 0.0022 },
  "claude-haiku-5-5": { prompt: 0.0001, completion: 0.0005 },
  "claude-sonnet-5-5": { prompt: 0.002, completion: 0.01 },
  "claude-opus-5-5": { prompt: 0.004, completion: 0.02 },
};
/** Modelo fora da tabela: preço declaradamente alto, para o teto parar antes. */
const PRECO_DESCONHECIDO = { prompt: 0.001, completion: 0.003 };

export function estimateCost(model, promptTokens, completionTokens) {
  const p = PRECO_POR_MIL[model] || PRECO_DESCONHECIDO;
  return (promptTokens / 1000) * p.prompt + (completionTokens / 1000) * p.completion;
}

const total = {
  totalCalls: 0,
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  totalCostUSD: 0,
  byModel: {},
  startedAt: new Date().toISOString(),
};

export function getUsageTotals() {
  return { ...total, byModel: { ...total.byModel } };
}

export function resetUsageTotals() {
  total.totalCalls = 0;
  total.totalPromptTokens = 0;
  total.totalCompletionTokens = 0;
  total.totalCostUSD = 0;
  total.byModel = {};
  total.startedAt = new Date().toISOString();
}

export function recordUsage({ model, promptTokens, completionTokens }) {
  const p = Number(promptTokens) || 0;
  const c = Number(completionTokens) || 0;
  const costUSD = estimateCost(model, p, c);
  total.totalCalls++;
  total.totalPromptTokens += p;
  total.totalCompletionTokens += c;
  total.totalCostUSD += costUSD;
  const m = (total.byModel[model || "unknown"] ||= {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    costUSD: 0,
  });
  m.calls++;
  m.promptTokens += p;
  m.completionTokens += c;
  m.costUSD += costUSD;
  return costUSD;
}
