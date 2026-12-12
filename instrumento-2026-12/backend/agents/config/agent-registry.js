/**
 * agents/config/agent-registry.js — ADAPTADOR PÚBLICO (não é espelho da plataforma).
 *
 * Na plataforma o registro diz qual modelo cada um das dezenas de agentes usa, e
 * um preset de plano pode trocá-los. O instrumento pede a configuração de cinco
 * agentes. Os valores abaixo são os do registro da plataforma no commit de
 * COMMIT-FONTE.txt, copiados à mão; o teste
 * `__tests__/instrumento-2026-12.adaptadores.test.mjs` confere que a configuração
 * EFETIVA de cada modelo e de cada juiz da rodada de 12/12/2026 sai idêntica à
 * que o código da plataforma produziu (fixtures/config-efetiva.json).
 *
 * Precedência, igual à da plataforma no que o instrumento usa:
 *   1. o padrão do agente;
 *   2. `customOverrides` do contexto da requisição (o modelo do experimento);
 *   3. o que quem chama passa em `getAgentConfig(chave, {...})`.
 *
 * Ficam de fora, de propósito: os presets de plano e as variáveis de ambiente
 * STI_<AGENTE>_*. Na rodada o plano era "custom", que não troca nada.
 */
import { getRequestContext } from "./request-context.js";

const PADRAO = Object.freeze({
  // os três agentes que simulam alunos: o sistema avaliado
  agent3a_advanced: {
    provider: "openrouter",
    model: "google/gemini-3.5-flash",
    temperature: 0.2,
    maxTokens: 24000,
  },
  agent3b_atrisk: {
    provider: "openrouter",
    model: "google/gemini-3.5-flash",
    temperature: 0.7,
    maxTokens: 24000,
  },
  agent3c_average: {
    provider: "openrouter",
    model: "google/gemini-3.5-flash",
    temperature: 0.4,
    maxTokens: 24000,
  },
  // base do juiz: dele ficam a temperatura e os limites; modelo e provedor vêm
  // da configuração do experimento (src/judge.js, `configDoJuiz`)
  agent9_review: {
    provider: "openrouter",
    model: "z-ai/glm-4.5",
    temperature: 0.1,
    maxTokens: 32000,
  },
  // só usado pelo estudo da tela (restrições de interface), fora da rodada
  agent0b_blueprint: {
    provider: "openrouter",
    model: "google/gemini-3.5-flash",
    temperature: 0.3,
    maxTokens: 8000,
  },
});

/** Não é o hash do registro da plataforma: marca que rodou pelo adaptador. */
export const REGISTRY_HASH = "adaptador-publico-2026-12";

export function getAgentConfig(agentKey, stateOverrides = {}) {
  const base = PADRAO[agentKey];
  if (!base) {
    throw new Error(
      `[adaptador público] agente desconhecido: ${agentKey}. O adaptador só conhece ${Object.keys(PADRAO).join(", ")}.`
    );
  }
  const ctx = getRequestContext();
  const doContexto = (ctx.customOverrides && ctx.customOverrides[agentKey]) || {};
  return {
    ...base,
    ...doContexto,
    agentKey,
    ...(stateOverrides.provider ? { provider: stateOverrides.provider } : {}),
    ...(stateOverrides.model ? { model: stateOverrides.model } : {}),
    ...(Number.isFinite(stateOverrides.temperature) ? { temperature: stateOverrides.temperature } : {}),
    ...(Number.isFinite(stateOverrides.maxTokens) ? { maxTokens: stateOverrides.maxTokens } : {}),
  };
}

export function listAgents() {
  return Object.keys(PADRAO);
}
