/**
 * instrumento-2026-12.adaptadores.test.mjs — os adaptadores públicos do instrumento
 * da rodada de 12/12/2026.
 *
 * A infraestrutura de acesso a modelo da plataforma não é publicada. No lugar
 * dela há adaptadores escritos para este repositório (instrumento-2026-12/
 * backend/agents/pipeline-core.js e os de configuração, contexto, custo e
 * registro). Eles NÃO foram o código que gerou os dados; existem para a geração
 * poder ser repetida.
 *
 * O que estes testes travam é a parte que decide a medida: a requisição que cada
 * modelo recebe. A referência é `fixtures/config-efetiva.json`, a configuração
 * efetiva de cada modelo, agente e juiz calculada com o CÓDIGO DA PLATAFORMA no
 * commit de COMMIT-FONTE.txt. O adaptador tem de produzir a mesma.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, it, expect } from "vitest";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const BASE = path.join(AQUI, "..", "instrumento-2026-12");
const B = path.join(BASE, "backend");

const { createLLM, callLLM, extractJson, getFallbacks, resetFallbackSignals, ChatOpenRouterPublico } =
  await import(path.join(B, "agents/pipeline-core.js"));
const { getAgentConfig, REGISTRY_HASH } = await import(path.join(B, "agents/config/agent-registry.js"));
const { runWithRequestContext, getRequestContext, isSimpleInterface } = await import(
  path.join(B, "agents/config/request-context.js")
);
const { getUsageTotals, resetUsageTotals, estimateCost } = await import(path.join(B, "lib/llm/cost-tracker.js"));
const { EXPERIMENT_CONFIG } = await import(path.join(B, "evaluation/validacao_ctat_2026/config.js"));
const { ajustesDoModelo } = await import(path.join(B, "evaluation/validacao_ctat_2026/src/run.js"));
const { configDoJuiz } = await import(path.join(B, "evaluation/validacao_ctat_2026/src/judge.js"));
const { JUIZES } = await import(path.join(B, "evaluation/validacao_ctat_2026/src/juiz-posterior.mjs"));

const REFERENCIA = JSON.parse(fs.readFileSync(path.join(BASE, "fixtures/config-efetiva.json"), "utf8"));
const AGENTES = ["agent3a_advanced", "agent3b_atrisk", "agent3c_average"];
const MODELOS = Object.keys(REFERENCIA.geradores);

/** A mesma limpeza usada para gravar a referência: sem rótulos, e `undefined` visível. */
const limpar = (c) => {
  const { purpose: _p, agentKey: _a, ...r } = c;
  return JSON.parse(JSON.stringify(r, (_k, v) => (v === undefined ? "__undefined__" : v)));
};

async function configDoModelo(id, agente) {
  const modelo = EXPERIMENT_CONFIG.models.find((m) => m.id === id);
  const aj = ajustesDoModelo(modelo);
  let cfg;
  await runWithRequestContext(
    {
      tier: "custom",
      customOverrides: Object.fromEntries(AGENTES.map((a) => [a, aj])),
      hardTimeoutFloorMs: modelo.tempoLimiteMs || 0,
    },
    async () => {
      cfg = getAgentConfig(agente);
    }
  );
  return cfg;
}

const chaves = {};
beforeEach(() => {
  chaves.or = process.env.OPENROUTER_API_KEY;
  chaves.an = process.env.ANTHROPIC_API_KEY;
  process.env.OPENROUTER_API_KEY = "chave-de-teste";
  process.env.ANTHROPIC_API_KEY = "chave-de-teste";
  resetUsageTotals();
});
afterEach(() => {
  for (const [k, v] of [
    ["OPENROUTER_API_KEY", chaves.or],
    ["ANTHROPIC_API_KEY", chaves.an],
  ]) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("a configuração efetiva é a que o código da plataforma produziu", () => {
  it("a referência cobre os seis modelos da rodada e os três agentes", () => {
    expect(MODELOS.sort()).toEqual(
      ["claude-haiku-5.5", "claude-sonnet-5.5", "gemini-4-neon", "gemma-4-26b", "gpt-6-luna", "qwen4-35b"].sort()
    );
  });

  for (const id of MODELOS) {
    it(`${id}: os três agentes saem com modelo, teto, temperatura e raciocínio iguais`, async () => {
      for (const agente of AGENTES) {
        expect(limpar(await configDoModelo(id, agente))).toEqual(REFERENCIA.geradores[id][agente]);
      }
    });
  }

  it("os três juízes saem iguais", () => {
    for (const id of Object.keys(REFERENCIA.juizes)) {
      expect(limpar(configDoJuiz({ juiz: JUIZES[id] }))).toEqual(REFERENCIA.juizes[id]);
    }
  });

  it("o hash do registro diz que rodou pelo adaptador, e agente desconhecido é recusado", () => {
    expect(REGISTRY_HASH).toBe("adaptador-publico-2026-12");
    expect(() => getAgentConfig("agent6_story")).toThrow(/agente desconhecido/);
  });

  it("fora de uma requisição o contexto é neutro", () => {
    expect(getRequestContext()).toMatchObject({ customOverrides: {}, hardTimeoutFloorMs: 0 });
    expect(isSimpleInterface()).toBe(false);
    expect(getAgentConfig("agent3b_atrisk")).toMatchObject({ temperature: 0.7, maxTokens: 24000 });
  });
});

describe("o corpo da requisição pela OpenRouter", () => {
  const msgs = [
    { role: "system", content: "sistema" },
    { role: "user", content: "pergunta" },
  ];
  const corpo = async (id, agente = "agent3a_advanced") =>
    JSON.parse(JSON.stringify(createLLM(await configDoModelo(id, agente)).corpo(msgs)));

  it("Luna: raciocínio baixo, teto de 24 mil e NENHUMA temperatura (o modelo não aceita)", async () => {
    const c = await corpo("gpt-6-luna");
    expect(c).toMatchObject({
      model: "openai/gpt-6-luna",
      max_tokens: 24000,
      reasoning: { effort: "low" },
      stream: false,
    });
    expect(c).not.toHaveProperty("temperature");
    expect(c.messages).toEqual([
      { role: "system", content: "sistema" },
      { role: "user", content: "pergunta" },
    ]);
  });

  it("Qwen4 e Neon: raciocínio baixo e a temperatura do agente", async () => {
    expect(await corpo("qwen4-35b", "agent3b_atrisk")).toMatchObject({
      model: "qwen/qwen4-35b-a3b",
      temperature: 0.7,
      reasoning: { effort: "low" },
    });
    expect(await corpo("gemini-4-neon", "agent3c_average")).toMatchObject({
      model: "google/gemini-4-neon",
      temperature: 0.4,
      reasoning: { effort: "low" },
    });
  });

  it("Gemma: a temperatura do agente e nenhum parâmetro de raciocínio (o modelo não raciocina)", async () => {
    const c = await corpo("gemma-4-26b");
    expect(c).toMatchObject({ model: "google/gemma-4-26b-a4b-it", temperature: 0.2, max_tokens: 24000 });
    expect(c).not.toHaveProperty("reasoning");
  });

  it("o juiz GLM sem raciocínio desliga o raciocínio; raciocinando, não manda nada", () => {
    const sem = createLLM(configDoJuiz({ juiz: JUIZES["glm-4.5"] })).corpo(msgs);
    expect(sem).toMatchObject({ model: "z-ai/glm-4.5", max_tokens: 2000, reasoning: { enabled: false } });
    const com = createLLM(configDoJuiz({ juiz: JUIZES["glm-4.5-raciocinando"] })).corpo(msgs);
    expect(com).toMatchObject({ model: "z-ai/glm-4.5", max_tokens: 20000, temperature: 0.1 });
    expect(com).not.toHaveProperty("reasoning");
  });
});

describe("a chamada pela OpenRouter", () => {
  const resposta = (status, corpo) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => corpo,
    text: async () => JSON.stringify(corpo),
  });
  const cliente = (fetchImpl) =>
    new ChatOpenRouterPublico({
      model: "google/gemma-4-26b-a4b-it",
      temperature: 0.2,
      maxTokens: 100,
      timeoutMs: 5000,
      maxRetries: 2,
      apiKey: "k",
      fetchImpl,
    });

  it("devolve o texto e soma o uso de tokens", async () => {
    const pedidos = [];
    const llm = cliente(async (url, init) => {
      pedidos.push({ url, corpo: JSON.parse(init.body), auth: init.headers.Authorization });
      return resposta(200, {
        choices: [{ message: { content: '{"ok": true}' } }],
        usage: { prompt_tokens: 1000, completion_tokens: 2000 },
      });
    });
    const r = await llm.invoke([{ role: "user", content: "oi" }]);
    expect(r.content).toBe('{"ok": true}');
    expect(pedidos[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(pedidos[0].auth).toBe("Bearer k");
    expect(pedidos[0].corpo.max_tokens).toBe(100);
    const uso = getUsageTotals().byModel["google/gemma-4-26b-a4b-it"];
    expect(uso).toMatchObject({ calls: 1, promptTokens: 1000, completionTokens: 2000 });
    expect(uso.costUSD).toBeCloseTo(estimateCost("google/gemma-4-26b-a4b-it", 1000, 2000), 9);
    expect(uso.costUSD).toBeCloseTo(0.0000675 + 2 * 0.0002025, 9);
  });

  it("erro 5xx vale nova tentativa; erro 4xx não", async () => {
    let n = 0;
    const comRetry = cliente(async () =>
      ++n === 1 ? resposta(503, { error: "cheio" }) : resposta(200, { choices: [{ message: { content: "ok" } }] })
    );
    expect((await comRetry.invoke([{ role: "user", content: "oi" }])).content).toBe("ok");
    expect(n).toBe(2);

    let m = 0;
    const semRetry = cliente(async () => (m++, resposta(400, { error: "pedido inválido" })));
    await expect(semRetry.invoke([{ role: "user", content: "oi" }])).rejects.toThrow(/respondeu 400/);
    expect(m).toBe(1);
  });
});

describe("callLLM: sem modelo reserva", () => {
  it("corpo vazio é erro, e a falha sobe sem segunda chamada em outro modelo", async () => {
    let chamadas = 0;
    const vazio = { invoke: async () => (chamadas++, { content: "   " }) };
    await expect(callLLM(vazio, "s", "u", { agent: "t", sessionId: "sessao" })).rejects.toThrow(/EMPTY_BODY/);
    expect(chamadas).toBe(1);
    expect(getFallbacks("sessao")).toEqual([]);
    resetFallbackSignals("sessao");
  });

  it("a mensagem de sistema leva a marca de cache, que o cliente da Anthropic usa", async () => {
    let recebidas;
    const llm = { invoke: async (m) => ((recebidas = m), { content: "ok" }) };
    expect(await callLLM(llm, "sistema", "pergunta")).toBe("ok");
    expect(recebidas[0]).toMatchObject({
      role: "system",
      content: "sistema",
      additional_kwargs: { cache_control: { type: "ephemeral" } },
    });
    expect(recebidas[1]).toEqual({ role: "user", content: "pergunta" });
  });

  it("o piso de tempo do contexto vale mais que o limite pedido na chamada", async () => {
    const lento = { invoke: () => new Promise(() => {}) };
    await runWithRequestContext({ hardTimeoutFloorMs: 40 }, async () => {
      await expect(callLLM(lento, "s", "u", { agent: "lento", hardTimeoutMs: 5 })).rejects.toThrow(
        /HARD_TIMEOUT_40ms:lento/
      );
    });
  });
});

describe("os dois provedores da rodada, e nenhum outro", () => {
  it("Anthropic: o cliente é o espelhado, com raciocínio adaptativo e esforço baixo", async () => {
    const llm = createLLM(await configDoModelo("claude-haiku-5.5", "agent3b_atrisk"));
    const p = llm.parametros([
      { role: "system", content: "sistema", additional_kwargs: { cache_control: { type: "ephemeral" } } },
      { role: "user", content: "pergunta" },
    ]);
    expect(p).toMatchObject({
      model: "claude-haiku-5-5",
      max_tokens: 24000,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      messages: [{ role: "user", content: "pergunta" }],
    });
    expect(p.system[0]).toEqual({ type: "text", text: "sistema", cache_control: { type: "ephemeral" } });
    expect(p).not.toHaveProperty("temperature");
  });

  it("sem a chave, falha em vez de trocar de modelo", () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    expect(() => createLLM({ provider: "anthropic", model: "claude-haiku-5-5" })).toThrow(/sem ANTHROPIC_API_KEY/);
    expect(() => createLLM({ provider: "openrouter", model: "x/y" })).toThrow(/sem OPENROUTER_API_KEY/);
  });

  it("provedor fora da rodada é recusado", () => {
    expect(() => createLLM({ provider: "zai", model: "glm-4.5" })).toThrow(/não existe no adaptador público/);
  });
});

describe("a leitura de JSON é a espelhada", () => {
  it("recupera a resposta truncada até o último elemento completo", () => {
    const truncado = '{"solutions": [{"step": 1, "value": "3"}, {"step": 2, "value": "4"}, {"step": 3, "val';
    const r = extractJson(truncado, { recuperarParcial: true });
    expect(r.solutions.map((s) => s.step)).toEqual([1, 2]);
  });

  it("sem JSON nenhum, lança", () => {
    expect(() => extractJson("não sei dizer")).toThrow(/no opening brace/);
  });
});
