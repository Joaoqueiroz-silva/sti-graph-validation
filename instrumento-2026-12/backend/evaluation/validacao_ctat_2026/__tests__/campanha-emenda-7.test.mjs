/**
 * campanha-emenda-7.test.mjs — a comparação entre modelos equivalentes.
 *
 * A Emenda 7 (12/12/2026) troca os modelos de agosto por pares equivalentes. Para
 * a comparação valer, quatro coisas têm de ser verdade, e nenhuma era garantida
 * pelo instrumento:
 *
 *   1. o JUIZ roda no modelo que o manifesto declara. Achado de 12/12: o preset
 *      de tier do produto trocava o juiz por um Gemini Flash-Lite, da mesma
 *      família do gerador de agosto, e o manifesto continuava dizendo GLM-4.5;
 *   2. todo modelo roda com o MESMO nível de raciocínio, e não com o padrão de
 *      cada fabricante;
 *   3. o custo de cada modelo é estimado pelo preço DELE. Sem a entrada exata, a
 *      tabela cobrava um Haiku pelo preço de um Opus e o teto parava a campanha;
 *   4. dois modelos sorteados no mesmo pacote recebem os MESMOS problemas.
 *
 * Tudo aqui roda sem chamar modelo.
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { EXPERIMENT_CONFIG } from "../config.js";
import {
  PLANOS,
  planoEquivalentes,
  nomeDoGrupo,
  arquivoDoExecutor,
  lerOpcoes,
  planejar,
  estadoDaChave,
  custoPorSaldo,
  impedimentos,
} from "../rodar-campanha.mjs";
import {
  ajustesDoModelo,
  exigirAmbiente,
  sortearAmostra,
  selecionarProblemas,
  comNovaTentativa,
  recusaEm,
  rodarReplicas,
  TENTATIVAS_POR_REPLICA,
} from "../src/run.js";
import { configDoJuiz, julgarProblema } from "../src/judge.js";
import { listarProblemas } from "../src/envelopes.js";
import {
  PARES,
  lerPorProblema,
  compararModelos,
  comparacaoEmMarkdown,
} from "../src/resumir-campanha.mjs";
import { estimateCost } from "../../../lib/llm/cost-tracker.js";
import { createLLM, callLLM, getAgentConfig } from "../../../agents/pipeline-core.js";
import { runWithRequestContext } from "../../../agents/config/request-context.js";
import { ChatAnthropicDireto } from "../../../agents/anthropic-client.js";
import { getUsageTotals } from "../../../lib/llm/cost-tracker.js";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";

const resultsDir = "/repo/backend/evaluation/validacao_ctat_2026/results";
const PEQUENOS = ["gpt-6-luna", "claude-haiku-5.5", "qwen4-35b", "gemma-4-26b"];
const TOPO = ["claude-opus-5.5", "gemini-4-neon", "claude-sonnet-5.5"];
const DIRETOS = ["claude-haiku-5.5", "claude-sonnet-5.5", "claude-opus-5.5"]; // Anthropic direta
const modelo = (id) => EXPERIMENT_CONFIG.models.find((m) => m.id === id);
const plano = planoEquivalentes();

describe("o plano dos modelos equivalentes", () => {
  it("tem 42 grupos: quatro pequenos nos seis pacotes inteiros e três de topo em amostra", () => {
    expect(plano.length).toBe(42);
    const principal = plano.filter((g) => g.bloco === "principal");
    const topo = plano.filter((g) => g.bloco === "topo");
    expect(principal.length).toBe(24);
    expect(topo.length).toBe(18);
    expect([...new Set(principal.map((g) => g.modelo))]).toEqual(PEQUENOS);
    expect([...new Set(topo.map((g) => g.modelo))]).toEqual(TOPO);
    // o bloco principal mede o pacote inteiro, com as réplicas da campanha
    for (const g of principal) {
      expect(g.amostra).toBeUndefined();
      expect(g.replicas).toBeUndefined();
    }
    // o topo é sondagem: amostra por pacote, uma réplica
    for (const g of topo) expect([g.amostra, g.replicas]).toEqual([3, 1]);
    // todos com a tela: é o grupo que os modelos têm em comum
    for (const g of plano) expect(g.flags).toEqual([]);
  });

  it("o tamanho da amostra do topo é ajustável, e valor inválido é erro", () => {
    const topo = planoEquivalentes({ porPacote: 2 }).filter((g) => g.bloco === "topo");
    expect(topo.every((g) => g.amostra === 2)).toBe(true);
    expect(() => planoEquivalentes({ porPacote: 0 })).toThrow(/por-pacote/);
  });

  it("a fila põe o bloco principal antes do topo e os modelos de um pacote em seguida", () => {
    // O roteiro para quando o custo chega ao teto. Com esta ordem, o que se
    // perde é o fim do topo, e os modelos comparados entre si ficam sempre com
    // os mesmos pacotes medidos.
    const blocos = plano.map((g) => g.bloco);
    expect(blocos.lastIndexOf("principal")).toBeLessThan(blocos.indexOf("topo"));
    for (let i = 0; i < 24; i += 4) {
      const pacotes = new Set(plano.slice(i, i + 4).map((g) => g.dominio));
      expect(pacotes.size, `grupos ${i} a ${i + 3}`).toBe(1);
      expect(plano.slice(i, i + 4).map((g) => g.modelo)).toEqual(PEQUENOS);
    }
    // no topo, o par Opus e Neon vem antes do Sonnet: se o teto chegar no meio
    // de um pacote, fica de fora o Sonnet, e não metade do par
    for (let i = 24; i < 42; i += 3) {
      expect(new Set(plano.slice(i, i + 3).map((g) => g.dominio)).size).toBe(1);
      expect(plano.slice(i, i + 3).map((g) => g.modelo)).toEqual(TOPO);
    }
    expect(TOPO.slice(0, 2)).toEqual(["claude-opus-5.5", "gemini-4-neon"]);
  });

  it("dois grupos nunca gravam no mesmo arquivo, nem no executor nem no destino", () => {
    for (const ensaio of [false, true]) {
      const arquivos = plano.map((g) => arquivoDoExecutor(g, { resultsDir, ensaio }));
      expect(new Set(arquivos).size, `ensaio=${ensaio}`).toBe(plano.length);
    }
    expect(new Set(plano.map(nomeDoGrupo)).size).toBe(plano.length);
  });

  it("todo modelo do plano existe na configuração do experimento", () => {
    for (const g of plano) expect(modelo(g.modelo), g.modelo).toBeTruthy();
  });

  it("o ensaio roda um grupo de CADA modelo, para medir o consumo de cada um", () => {
    const ensaio = planejar({ plano: "equivalentes", ensaio: true });
    expect(ensaio.map((g) => g.modelo)).toEqual([...PEQUENOS, ...TOPO]);
    expect(planejar({ plano: "equivalentes", ensaio: true, so: ["8_12"] }).length).toBe(7);
    // o plano de agosto continua com o ensaio de um grupo só
    expect(planejar({ plano: "agosto", ensaio: true }).length).toBe(1);
  });

  it("filtra por modelo, e o teto padrão do plano é US$ 15", () => {
    expect(
      planejar({ plano: "equivalentes", modelos: ["claude-opus-5.5"] }).map((g) => g.modelo)
    ).toEqual(Array(6).fill("claude-opus-5.5"));
    expect(lerOpcoes(["--plano", "equivalentes"]).tetoUSD).toBe(PLANOS.equivalentes.tetoUSD);
    expect(PLANOS.equivalentes.tetoUSD).toBe(15);
    expect(lerOpcoes(["--plano", "equivalentes", "--teto-usd", "9"]).tetoUSD).toBe(9);
    expect(lerOpcoes([]).tetoUSD).toBe(45);
    expect(() => lerOpcoes(["--plano", "setembro"])).toThrow(/plano desconhecido/);
  });
});

describe("o custo de cada modelo é estimado pelo preço dele", () => {
  it("a tabela de custo tem o preço exato de todo modelo do plano e do juiz", () => {
    // Sem entrada exata a tabela casa por prefixo: `anthropic/claude-haiku-5.5`
    // sairia pelo preço do `anthropic/claude-opus-4.7`, 150 vezes mais caro, e o
    // teto de custo pararia a campanha no primeiro grupo.
    const declarados = [...new Set(plano.map((g) => g.modelo))].map((id) => modelo(id));
    declarados.push(EXPERIMENT_CONFIG.judge);
    for (const m of declarados) {
      expect(m.preco, m.model).toBeTruthy();
      expect(estimateCost(m.model, 1e6, 0), `entrada de ${m.model}`).toBeCloseTo(
        m.preco.entrada,
        6
      );
      expect(estimateCost(m.model, 0, 1e6), `saída de ${m.model}`).toBeCloseTo(m.preco.saida, 6);
    }
  });

  it("o modelo de agosto deixou de ser cobrado pelo preço de outro", () => {
    // regressão de 24/08: o gemini-2.5-flash-lite saía pelo preço do 3.5-flash-lite
    expect(estimateCost("google/gemini-2.5-flash-lite", 1e6, 1e6)).toBeCloseTo(0.5, 6);
  });
});

describe("todo modelo roda com a mesma configuração, até onde o provedor deixa", () => {
  it("os modelos com raciocínio pedem todos o mesmo nível", () => {
    const niveis = [...PEQUENOS, ...TOPO].map((id) => modelo(id).raciocinio).filter(Boolean);
    expect(niveis.length).toBe(6); // o Gemma 4 não tem raciocínio
    expect(new Set(niveis)).toEqual(new Set(["low"]));
    expect(modelo("gemma-4-26b").raciocinio).toBeNull();
  });

  it("os ajustes viram parâmetros da requisição, e o modelo de agosto sai como saía", () => {
    expect(ajustesDoModelo(modelo("gemini-flash-lite"))).toEqual({
      provider: "openrouter",
      model: "google/gemini-2.5-flash-lite",
      maxTokens: 24000,
    });
    const luna = ajustesDoModelo(modelo("gpt-6-luna"));
    expect(luna.modelKwargs.reasoning).toEqual({ effort: "low" });
    expect("temperature" in luna.modelKwargs).toBe(true);
    expect(luna.modelKwargs.temperature).toBeUndefined();
    const neon = ajustesDoModelo(modelo("gemini-4-neon"));
    expect(neon.modelKwargs).toEqual({ reasoning: { effort: "low" } });
    expect(ajustesDoModelo(modelo("gemma-4-26b")).modelKwargs).toBeUndefined();
  });

  it("o corpo da requisição leva o raciocínio e omite a temperatura de quem não a aceita", async () => {
    const antes = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = antes || "chave-ficticia-sem-rede";
    try {
      const corpo = async (id) => {
        const ajustes = ajustesDoModelo(modelo(id));
        let p;
        await runWithRequestContext(
          { tier: "custom", customOverrides: { agent3b_atrisk: ajustes } },
          async () => {
            p = createLLM(getAgentConfig("agent3b_atrisk")).invocationParams({});
          }
        );
        return JSON.parse(JSON.stringify(p)); // como vai para a rede: sem os indefinidos
      };
      const luna = await corpo("gpt-6-luna");
      expect(luna.model).toBe("openai/gpt-6-luna");
      expect(luna.reasoning).toEqual({ effort: "low" });
      expect("temperature" in luna).toBe(false);
      expect(luna.max_tokens).toBe(24000);

      const qwen = await corpo("qwen4-35b");
      expect(qwen.reasoning).toEqual({ effort: "low" });
      expect(qwen.temperature).toBe(0.7); // a do agente 3b, como em agosto

      const agosto = await corpo("gemini-flash-lite");
      expect(agosto.reasoning).toBeUndefined();
      expect(agosto.temperature).toBe(0.7);
    } finally {
      if (antes === undefined) delete process.env.OPENROUTER_API_KEY;
    }
  });
});

describe("o juiz roda no modelo que o manifesto declara (achado de 12/12/2026)", () => {
  it("fora de uma requisição, e em qualquer tier, o juiz é o da configuração do experimento", async () => {
    // O preset "balanced" do produto põe o agent9_review num Gemini Flash-Lite.
    // É o tier que vale fora de uma requisição, que é onde o juiz roda.
    expect(getAgentConfig("agent9_review").model).not.toBe(EXPERIMENT_CONFIG.judge.model);

    const esperado = { provider: "openrouter", model: "z-ai/glm-4.5" };
    expect(EXPERIMENT_CONFIG.judge).toMatchObject(esperado);
    expect(configDoJuiz()).toMatchObject(esperado);
    for (const tier of ["balanced", "premium", "speed", "custom"]) {
      await runWithRequestContext({ tier }, async () => {
        expect(configDoJuiz(), tier).toMatchObject(esperado);
      });
    }
  });

  it("o juiz é de família diferente de todos os geradores do plano", () => {
    const familia = (slug) => slug.split("/")[0];
    const doJuiz = familia(EXPERIMENT_CONFIG.judge.model);
    for (const id of [...PEQUENOS, ...TOPO]) {
      expect(familia(modelo(id).model), id).not.toBe(doJuiz);
    }
  });
});

describe("a amostra do topo é sorteada, e é a mesma para os dois modelos", () => {
  const nomes = (lista) => lista.map((c) => c.caso);
  const casos = ["delta", "alfa", "eco", "bravo", "charlie", "fox", "golfe"].map((caso) => ({
    caso,
  }));

  it("o sorteio depende só dos nomes e da semente, não da ordem de chegada", () => {
    const a = nomes(sortearAmostra(casos, 3, 42));
    const b = nomes(sortearAmostra(casos.slice().reverse(), 3, 42));
    expect(a.length).toBe(3);
    expect(new Set(a)).toEqual(new Set(b));
    // outra semente, outro sorteio (com 7 nomes e 3 vagas há 35 combinações)
    const outras = [1, 2, 3, 4, 5].map((s) => nomes(sortearAmostra(casos, 3, s)).join());
    expect(new Set([a.join(), ...outras]).size).toBeGreaterThan(1);
  });

  it("devolve na ordem do pacote e recusa tamanho inválido", () => {
    const a = nomes(sortearAmostra(casos, 3, 42));
    const naOrdem = nomes(casos).filter((c) => a.includes(c));
    expect(a).toEqual(naOrdem);
    expect(() => sortearAmostra(casos, 0)).toThrow(/inteiro positivo/);
  });

  it("no 6.18 de verdade, a amostra sai só dos dez problemas que o corpus mede", () => {
    const { casos: reais } = listarProblemas(EXPERIMENT_CONFIG.domains["6_18"].dir);
    const { alvo, sorteio } = selecionarProblemas(reais, { amostra: 3, seed: 42 });
    expect(alvo.length).toBe(3);
    expect(sorteio).toMatchObject({ pedidos: 3, aptos: 10, semente: 42 });
    expect(sorteio.casos).toEqual(alvo.map((c) => c.caso));
    // pedir mais do que existe mede o que existe, sem inventar
    expect(selecionarProblemas(reais, { amostra: 50 }).alvo.length).toBe(10);
    // e duas chamadas dão os mesmos problemas: é o que pareia Opus e Neon
    expect(selecionarProblemas(reais, { amostra: 3, seed: 42 }).sorteio.casos).toEqual(
      sorteio.casos
    );
  });

  it("sem amostra, a seleção é a de sempre", () => {
    const { casos: reais } = listarProblemas(EXPERIMENT_CONFIG.domains["6_18"].dir);
    expect(selecionarProblemas(reais).alvo.length).toBe(20);
    expect(selecionarProblemas(reais).sorteio).toBeNull();
    expect(selecionarProblemas(reais, { limite: 2 }).alvo.length).toBe(2);
  });
});

describe("o custo cobrado vem do provedor", () => {
  it("lê uso e limite da resposta, e devolve nulo no que não vier como número", () => {
    expect(estadoDaChave({ data: { usage: 1.25, limit: 15, limit_remaining: 13.75 } })).toEqual({
      usado: 1.25,
      limite: 15,
      restante: 13.75,
    });
    expect(estadoDaChave({ data: { usage: 0, limit: null } })).toEqual({
      usado: 0,
      limite: null,
      restante: null,
    });
    expect(estadoDaChave(null)).toEqual({ usado: null, limite: null, restante: null });
    expect(estadoDaChave({ error: { message: "x" } }).usado).toBeNull();
  });
});

// ── o roteiro, de ponta a ponta, com o executor de mentira ────────────────────

const aqui = path.dirname(fileURLToPath(import.meta.url));
const roteiro = path.resolve(aqui, "../rodar-campanha.mjs");
const falso = path.resolve(aqui, "fixtures/executor-falso.mjs");

function rodar(base, args, extra = {}) {
  const r = spawnSync(
    process.execPath,
    [
      roteiro,
      "--executar",
      "--permitir-sujo",
      "--plano",
      "equivalentes",
      "--destino",
      path.join(base, "destino"),
      ...args,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        OPENROUTER_API_KEY: "chave-ficticia-de-teste",
        ANTHROPIC_API_KEY: "chave-ficticia-de-teste",
        STI_CAMPANHA_EXECUTOR: falso,
        STI_CAMPANHA_RESULTS_DIR: path.join(base, "trabalho"),
        ...extra,
      },
    }
  );
  return { codigo: r.status, saida: `${r.stdout}\n${r.stderr}` };
}
const jsons = (pasta) =>
  fs.existsSync(pasta)
    ? fs
        .readdirSync(pasta)
        .filter((f) => f.endsWith(".json") && f !== "MANIFESTO.json")
        .sort()
    : [];
const ler = (arquivo) => JSON.parse(fs.readFileSync(arquivo, "utf8"));

describe("o roteiro roda o plano dos equivalentes", () => {
  it("com grupos em paralelo, guarda os sete de um pacote, e o topo vai com amostra e uma réplica", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro7-"));
    try {
      const r = rodar(base, ["--so", "7_12", "--paralelo", "4"]);
      expect(r.codigo, r.saida).toBe(0);
      const destino = path.join(base, "destino");
      expect(jsons(destino)).toEqual(
        [...PEQUENOS, ...TOPO].map((m) => `7_12-tela-${m}.json`).sort()
      );
      const m = ler(path.join(destino, "MANIFESTO.json"));
      expect(m.plano).toBe("equivalentes");
      expect(m.grupos.length).toBe(7);
      expect(m.terminadaEm).toBeTruthy();
      // sete grupos de US$ 1 no executor de mentira, cada um no saldo do seu modelo
      expect(m.custoAcumuladoUSD).toBe(4); // Luna, Qwen4, Gemma, Neon: OpenRouter
      expect(m.custoAnthropicAcumuladoUSD).toBe(3); // Haiku, Sonnet, Opus: Anthropic
      for (const g of m.grupos) {
        expect(g.custoAnthropicEstimadoUSD, g.nome).toBe(DIRETOS.includes(g.modelo) ? 1 : 0);
      }

      const opus = ler(path.join(destino, "7_12-tela-claude-opus-5.5.json"));
      expect(opus.escopo).toBe("parcial");
      expect(opus.manifesto.replicas).toBe(1);
      const luna = ler(path.join(destino, "7_12-tela-gpt-6-luna.json"));
      expect(luna.escopo).toBe("completa");
      expect(luna.manifesto.replicas).toBe(3);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("se um grupo falha em paralelo, os que já rodavam são guardados e o roteiro sai com erro", () => {
    // Os grupos em andamento são pagos de qualquer jeito. Derrubar o processo
    // na primeira falha jogaria fora o resultado deles.
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro7-"));
    try {
      const r = rodar(base, ["--so", "7_12", "--modelos", PEQUENOS.join(","), "--paralelo", "4"], {
        FALSO_FALHA_MODELO: "qwen4-35b",
      });
      expect(r.codigo).toBe(1);
      expect(r.saida).toMatch(/qwen4-35b não terminou/);
      expect(jsons(path.join(base, "destino"))).toEqual(
        PEQUENOS.filter((m) => m !== "qwen4-35b")
          .map((m) => `7_12-tela-${m}.json`)
          .sort()
      );
      // e a retomada roda só o que faltou
      const de_novo = rodar(base, [
        "--so",
        "7_12",
        "--modelos",
        PEQUENOS.join(","),
        "--paralelo",
        "4",
        "--retomar",
      ]);
      expect(de_novo.codigo, de_novo.saida).toBe(0);
      expect(jsons(path.join(base, "destino")).length).toBe(4);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("o teto para a fila no bloco principal antes de chegar ao topo", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro7-"));
    try {
      // Luna, Qwen4 e Gemma somam US$ 3 na OpenRouter; o Haiku é da Anthropic
      const r = rodar(base, ["--so", "7_12", "--teto-usd", "3"]);
      expect(r.codigo).toBe(1);
      expect(r.saida).toMatch(/teto/);
      expect(r.saida).toMatch(/OpenRouter/);
      expect(jsons(path.join(base, "destino"))).toEqual(
        PEQUENOS.map((m) => `7_12-tela-${m}.json`).sort()
      );
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("o teto da Anthropic é separado do da OpenRouter, e também para a fila", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro7-"));
    try {
      const r = rodar(base, ["--so", "7_12", "--teto-anthropic-usd", "1"]);
      expect(r.codigo).toBe(1);
      expect(r.saida).toMatch(/custo estimado na Anthropic/);
      // roda o Luna (OpenRouter) e o Haiku (Anthropic, US$ 1), e para antes do Qwen4
      expect(jsons(path.join(base, "destino"))).toEqual([
        "7_12-tela-claude-haiku-5.5.json",
        "7_12-tela-gpt-6-luna.json",
      ]);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("sem a chave da Anthropic o plano não começa, e diz o que falta", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro7-"));
    try {
      const r = rodar(base, ["--so", "7_12"], { ANTHROPIC_API_KEY: "" });
      expect(r.codigo).toBe(1);
      expect(r.saida).toMatch(/falta a chave da Anthropic/);
      expect(jsons(path.join(base, "destino"))).toEqual([]);
      // só com modelos da OpenRouter a chave da Anthropic não é exigida
      const r2 = rodar(base, ["--so", "7_12", "--modelos", "gpt-6-luna"], {
        ANTHROPIC_API_KEY: "",
      });
      expect(r2.codigo, r2.saida).toBe(0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("o ensaio roda os sete modelos com um problema sorteado e uma réplica", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro7-"));
    try {
      const r = rodar(base, ["--ensaio", "--so", "8_12"]);
      expect(r.codigo, r.saida).toBe(0);
      const pasta = path.join(base, "destino", "ensaio");
      expect(jsons(pasta).length).toBe(7);
      for (const f of jsons(pasta)) {
        const d = ler(path.join(pasta, f));
        expect([d.escopo, d.manifesto.replicas], f).toEqual(["parcial", 1]);
      }
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

// ── a comparação entre modelos, com arquivos fabricados ───────────────────────

const metrica = (value) => ({ value, applicable: true, reason: null });
function arquivoDe(pasta, { dominio, modeloId, casos, amostra = null, semTela = false }) {
  const resultados = Object.entries(casos).map(([caso, q2]) => ({
    caso,
    estado: "ok",
    metrics: {
      q2: metrica(q2),
      q3a: metrica(1),
      q3aOrdem: metrica(1),
      q3b: metrica(0.5),
      q4: q2 === null ? { value: null, applicable: false } : metrica(q2),
    },
  }));
  fs.writeFileSync(
    path.join(pasta, `${dominio}-${semTela ? "controle" : "tela"}-${modeloId}.json`),
    JSON.stringify({
      escopo: amostra ? "parcial" : "completa",
      manifesto: {
        dominio,
        modeloPretendido: { id: modeloId, model: `x/${modeloId}` },
        replicas: amostra ? 1 : 3,
        opts: { semTela },
        amostra: amostra ? { casos: Object.keys(casos) } : null,
      },
      agregado: { n: { total: resultados.length, medidos: resultados.length } },
      resultados,
    })
  );
}

describe("a comparação entre modelos sai do que foi medido, par a par", () => {
  it("compara só nos problemas que os dois mediram, e um par sem dado aparece vazio", () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "comparacao-"));
    try {
      const casosA = { p1: 0.9, p2: 0.8, p3: 0.7, p4: 0.6 };
      const casosB = { p1: 0.5, p2: 0.5, p3: 0.5, p4: 0.5 };
      arquivoDe(pasta, { dominio: "7_12", modeloId: "claude-haiku-5.5", casos: casosA });
      arquivoDe(pasta, { dominio: "7_12", modeloId: "gpt-6-luna", casos: casosB });
      arquivoDe(pasta, { dominio: "8_12", modeloId: "claude-haiku-5.5", casos: { z1: 1 } });
      // o topo mediu só dois problemas do 7.12, com uma réplica
      arquivoDe(pasta, {
        dominio: "7_12",
        modeloId: "claude-opus-5.5",
        casos: { p1: 1, p3: 1 },
        amostra: true,
      });
      // um grupo de controle na mesma pasta não entra na comparação entre modelos
      arquivoDe(pasta, {
        dominio: "7_12",
        modeloId: "gpt-6-luna",
        casos: { p1: 0 },
        semTela: true,
      });

      const arquivos = lerPorProblema(pasta);
      expect(arquivos.length).toBe(4);
      const c = compararModelos(arquivos, { iterations: 500 });

      const haiku = c.modelos.find((m) => m.modelo === "claude-haiku-5.5");
      expect(haiku).toMatchObject({ pacotes: 2, problemas: 5, porAmostra: false });
      expect(haiku.q2).toEqual({ m: 80, n: 5 }); // (0,9+0,8+0,7+0,6+1)/5
      expect(c.modelos.find((m) => m.modelo === "claude-opus-5.5").porAmostra).toBe(true);

      // Haiku − Luna: só os quatro problemas do 7.12 (o 8.12 o Luna não mediu)
      const hl = c.pares.find((p) => p.a === "claude-haiku-5.5" && p.b === "gpt-6-luna");
      expect(hl.problemasEmComum).toBe(4);
      expect(hl.q2.dif).toBe(25);
      expect(hl.q2.n).toBe(4);
      expect(hl.q2.li).toBeGreaterThan(0); // todas as diferenças são positivas
      expect(hl.q2.ls).toBeLessThanOrEqual(40);

      // Opus − Haiku: só os dois problemas da amostra
      const oh = c.pares.find((p) => p.a === "claude-opus-5.5" && p.b === "claude-haiku-5.5");
      expect(oh.problemasEmComum).toBe(2);
      expect(oh.q2.dif).toBe(20); // (1−0,9 + 1−0,7)/2

      // Opus − Neon: o Neon não rodou; o par aparece, vazio
      const on = c.pares.find((p) => p.a === "claude-opus-5.5" && p.b === "gemini-4-neon");
      expect(on.problemasEmComum).toBe(0);
      expect(on.q2).toBeNull();
      // par em que nenhum dos dois está na pasta não é desta campanha
      expect(c.pares.find((p) => p.a === "qwen4-35b" && p.b === "gemma-4-26b")).toBeUndefined();

      const md = comparacaoEmMarkdown(c);
      expect(md).toMatch(/claude-opus-5\.5 \(amostra\)/);
      expect(md).toMatch(/claude-haiku-5\.5 − gpt-6-luna \| mesmo preço/);
      expect(md).toMatch(/\+25 \[\+/);
    } finally {
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  });

  it("os pares fixados só citam modelos que estão no plano", () => {
    const noPlano = new Set(plano.map((g) => g.modelo));
    for (const [a, b] of PARES) {
      expect(noPlano.has(a), a).toBe(true);
      expect(noPlano.has(b), b).toBe(true);
    }
  });
});

// ── o que o ensaio de 12/12/2026 mostrou, travado em teste ────────────────────
//
// O ensaio (um problema do 8.12 em cada modelo, US$ 1,11) terminou com três
// modelos descartados por tempo limite, um grupo inteiro perdido por causa de um
// veredito cortado do juiz, e o juiz gastando de 500 a 16.000 tokens por veredito.

describe("tempo limite que morde mede o tempo limite, não o modelo", () => {
  it("os seis modelos da Emenda 7 rodam com dez minutos por chamada; o de agosto, como antes", () => {
    for (const id of [...PEQUENOS, ...TOPO]) {
      expect(modelo(id).tempoLimiteMs, id).toBe(600000);
      expect(ajustesDoModelo(modelo(id)).timeoutMs, id).toBe(600000);
    }
    expect("timeoutMs" in ajustesDoModelo(modelo("gemini-flash-lite"))).toBe(false);
  });

  it("o piso da requisição vence o tempo limite fixo de uma chamada", async () => {
    // O agente 3b passa `hardTimeoutMs: 150_000` em cada chamada. Sem o piso,
    // nenhuma configuração do experimento conseguia dar mais tempo a ele.
    const lento = () => ({
      _stiProvider: "openrouter",
      invoke: (_mensagens, options) =>
        new Promise((resolve, reject) => {
          const t = setTimeout(() => resolve({ content: "pronto" }), 60);
          options.signal.addEventListener("abort", () => {
            clearTimeout(t);
            reject(options.signal.reason);
          });
        }),
    });
    // sem reserva: se o primário estoura, o erro aparece em vez de ir para a rede
    const userLlm = {
      mode: "openai-oauth",
      fallbackToPlatform: false,
      oauth: { accessToken: "x" },
    };
    await expect(
      runWithRequestContext({ userLlm }, () =>
        callLLM(lento(), "sistema", "usuário", { agent: "teste-piso", hardTimeoutMs: 10 })
      )
    ).rejects.toThrow(/HARD_TIMEOUT/);
    await expect(
      runWithRequestContext({ userLlm, hardTimeoutFloorMs: 2000 }, () =>
        callLLM(lento(), "sistema", "usuário", { agent: "teste-piso", hardTimeoutMs: 10 })
      )
    ).resolves.toBe("pronto");
  });
});

describe("o juiz dá o veredito sem raciocinar, e a falha de um item não derruba o grupo", () => {
  it("a configuração do juiz desliga o raciocínio, encurta a saída e o tempo limite", () => {
    const antes = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY = antes || "chave-ficticia-sem-rede";
    try {
      const cfg = configDoJuiz();
      expect(cfg).toMatchObject({ model: "z-ai/glm-4.5", maxTokens: 2000, timeoutMs: 60000 });
      const corpo = JSON.parse(JSON.stringify(createLLM(cfg).invocationParams({})));
      expect(corpo.reasoning).toEqual({ enabled: false });
      expect(corpo.max_tokens).toBe(2000);
      expect(corpo.temperature).toBe(0.1);
    } finally {
      if (antes === undefined) delete process.env.OPENROUTER_API_KEY;
    }
  });

  const cenario = {
    problema: "Quanto é 1/2 + 1/4?",
    respostaCorreta: "3/4",
    extrasRobo: ["2/6", "1/8", "2/4"],
    conceituaisEspecialista: ["1/6"],
  };

  it("item em que o juiz dá erro sai como não julgado, e os outros são julgados", async () => {
    // No ensaio, um JSON cortado do juiz matou o processo do Gemma 4 e levou
    // junto as gerações já pagas daquele grupo.
    const juiz = async (_p, _r, candidato) => {
      if (candidato === "1/8") throw new Error("Failed to parse JSON from LLM response");
      return { valid: candidato !== "2/4", category: "x", reason: "" };
    };
    const j = await julgarProblema({
      ...cenario,
      opts: { judge: juiz, veioDoReserva: () => false },
    });
    expect(j.naoJulgados.map((x) => x.candidate)).toEqual(["1/8"]);
    expect(j.naoJulgados[0].motivo).toMatch(/erro do juiz/);
    expect(j.julgamentos.length).toBe(j.itens.length - 1);
    // Q5 só sobre os extras que o juiz julgou: 2/6 válido, 2/4 não
    expect(j.q5).toMatchObject({ value: 0.5, applicable: true });
  });

  it("resposta que veio do modelo reserva não conta como veredito do juiz", async () => {
    // No ensaio, um veredito do Haiku e um do Luna passaram de 150 s e foram
    // dados por um Gemini Flash-Lite, sem nenhum registro.
    const chamadas = [];
    const juiz = async (_p, _r, candidato, opts) => {
      chamadas.push([candidato, opts.sessionId]);
      return { valid: true, category: "x", reason: "" };
    };
    const reservas = new Set();
    const j = await julgarProblema({
      ...cenario,
      opts: {
        judge: juiz,
        sessionId: "7_12:caso",
        veioDoReserva: (sessao) => {
          const candidato = chamadas.find(([, s]) => s === sessao)[0];
          if (candidato === "2/6") reservas.add(sessao);
          return candidato === "2/6";
        },
      },
    });
    expect(j.naoJulgados.map((x) => x.candidate)).toEqual(["2/6"]);
    expect(j.naoJulgados[0].motivo).toMatch(/modelo reserva/);
    expect(reservas.size).toBe(1);
    // cada item tem a sua sessão: o reserva de um não contamina o seguinte
    expect(new Set(chamadas.map(([, s]) => s)).size).toBe(chamadas.length);
    expect(j.julgamentos.some((x) => x.candidate === "2/6")).toBe(false);
  });

  it("se o juiz não julga nenhum extra, o Q5 não se aplica e diz por quê", async () => {
    const juiz = async (_p, _r, candidato) => {
      if (cenario.extrasRobo.includes(candidato)) throw new Error("fora do ar");
      return { valid: true, category: "x", reason: "" };
    };
    const j = await julgarProblema({
      ...cenario,
      opts: { judge: juiz, veioDoReserva: () => false },
    });
    expect(j.q5.applicable).toBe(false);
    expect(j.q5.reason).toMatch(/não julgou/);
  });
});

describe("réplica que falha por infraestrutura é refeita uma vez", () => {
  it("a segunda tentativa vale quando a primeira falha ou vem contaminada", async () => {
    expect(TENTATIVAS_POR_REPLICA).toBe(2);
    const sequencia = (...resultados) => {
      let i = 0;
      return async () => {
        const r = resultados[i++];
        if (r instanceof Error) throw r;
        return r;
      };
    };
    const ok = { estado: "ok", metrics: {} };
    expect(await comNovaTentativa(sequencia(ok))).toMatchObject({ estado: "ok", tentativas: 1 });
    expect(
      await comNovaTentativa(sequencia({ estado: "ok", contaminadoPorFallback: true }, ok))
    ).toMatchObject({ estado: "ok", tentativas: 2 });
    expect(await comNovaTentativa(sequencia(new Error("tempo limite"), ok))).toMatchObject({
      estado: "ok",
      tentativas: 2,
    });
    // duas falhas: fica a falha, com o motivo, e não há terceira tentativa
    const duas = await comNovaTentativa(
      sequencia(new Error("corpo vazio"), new Error("corpo vazio"), ok)
    );
    expect(duas).toMatchObject({ estado: "falha", motivoFalha: "corpo vazio", tentativas: 2 });
  });
});

describe("a rodada pode deixar o juiz para depois e rodar as réplicas juntas", () => {
  it("as réplicas em paralelo voltam na ordem, cada uma com a sua nova tentativa", async () => {
    const emAndamento = { agora: 0, pico: 0 };
    const chamadas = [];
    const fn = async (k) => {
      chamadas.push(k);
      emAndamento.agora++;
      emAndamento.pico = Math.max(emAndamento.pico, emAndamento.agora);
      await new Promise((r) => setTimeout(r, 30 - k * 5)); // a réplica 3 termina primeiro
      emAndamento.agora--;
      if (k === 2 && chamadas.filter((x) => x === 2).length === 1) throw new Error("tempo limite");
      return { estado: "ok", metrics: { k } };
    };
    const runs = await rodarReplicas(3, fn, { emParalelo: true });
    expect(runs.map((r) => r.replica)).toEqual([1, 2, 3]);
    expect(runs.map((r) => r.tentativas)).toEqual([1, 2, 1]);
    expect(emAndamento.pico).toBe(3);

    // uma depois da outra, como sempre foi
    emAndamento.pico = 0;
    const emFila = await rodarReplicas(3, fn);
    expect(emFila.map((r) => r.replica)).toEqual([1, 2, 3]);
    expect(emAndamento.pico).toBe(1);
  });

  it("o roteiro repassa --sem-juiz e --replicas-em-paralelo ao executor", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro7-"));
    try {
      const r = rodar(base, [
        "--so",
        "7_12",
        "--modelos",
        "gpt-6-luna",
        "--sem-juiz",
        "--replicas-em-paralelo",
      ]);
      expect(r.codigo, r.saida).toBe(0);
      const d = ler(path.join(base, "destino", "7_12-tela-gpt-6-luna.json"));
      expect(d.manifesto.argumentos).toContain("--skip-judge");
      expect(d.manifesto.argumentos).toContain("--replicas-em-paralelo");
      // e sem as opções, não repassa
      const base2 = path.join(base, "outra");
      const r2 = rodar(base2, ["--so", "7_12", "--modelos", "gpt-6-luna"]);
      expect(r2.codigo, r2.saida).toBe(0);
      const d2 = ler(path.join(base2, "destino", "7_12-tela-gpt-6-luna.json"));
      expect(d2.manifesto.argumentos).not.toContain("--skip-judge");
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

// ── Claude direto na Anthropic (E7.10) ────────────────────────────────────────

/** Um cliente de mentira com a forma do SDK: `messages.stream(...).finalMessage()`. */
function clienteFalso(resposta) {
  const chamadas = [];
  return {
    chamadas,
    messages: {
      stream: (params, opcoes) => {
        chamadas.push({ params, opcoes });
        return { finalMessage: async () => resposta };
      },
    },
  };
}
const respostaOk = {
  stop_reason: "end_turn",
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text: '{"a":' },
    { type: "text", text: "1}" },
  ],
  usage: {
    input_tokens: 100,
    cache_creation_input_tokens: 20,
    cache_read_input_tokens: 30,
    output_tokens: 40,
  },
};

describe("os modelos Claude são chamados direto na Anthropic", () => {
  it("Haiku, Sonnet e Opus usam o provedor direto, com o id da API e o mesmo nível de raciocínio", () => {
    const ids = {
      "claude-haiku-5.5": "claude-haiku-5-5",
      "claude-sonnet-5.5": "claude-sonnet-5-5",
      "claude-opus-5.5": "claude-opus-5-5",
    };
    for (const [id, daApi] of Object.entries(ids)) {
      expect(ajustesDoModelo(modelo(id)), id).toEqual({
        provider: "anthropic",
        model: daApi,
        maxTokens: 24000,
        timeoutMs: 600000,
        effort: "low",
      });
    }
    // os outros continuam na OpenRouter
    for (const id of ["gpt-6-luna", "qwen4-35b", "gemma-4-26b", "gemini-4-neon"]) {
      expect(modelo(id).provider, id).toBe("openrouter");
    }
  });

  it("o corpo leva raciocínio adaptativo e o nível pedido, sem temperatura, e o prompt de sistema com cache", () => {
    const llm = new ChatAnthropicDireto({
      model: "claude-opus-5-5",
      maxTokens: 24000,
      effort: "low",
      client: clienteFalso(respostaOk),
    });
    const sistema = new SystemMessage({ content: "instruções" });
    sistema.additional_kwargs.cache_control = { type: "ephemeral" };
    const corpo = llm.parametros([sistema, new HumanMessage("resolva")]);
    expect(corpo).toEqual({
      model: "claude-opus-5-5",
      max_tokens: 24000,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      system: [{ type: "text", text: "instruções", cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: "resolva" }],
    });
    // Opus 5.5 recusa `temperature`; e não há troca de modelo embutida
    expect("temperature" in corpo).toBe(false);
    expect("fallbacks" in corpo).toBe(false);
  });

  it("devolve o texto da resposta, repassa o cancelamento e o tempo limite, e registra o uso", async () => {
    const cliente = clienteFalso(respostaOk);
    const llm = new ChatAnthropicDireto({
      model: "claude-haiku-5-5",
      effort: "low",
      timeoutMs: 600000,
      client: cliente,
    });
    const antes = getUsageTotals().byModel["claude-haiku-5-5"] || {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
    };
    const sinal = new AbortController().signal;
    const r = await llm.invoke([new HumanMessage("oi")], { signal: sinal });
    expect(r.content).toBe('{"a":1}'); // só os blocos de texto, na ordem
    expect(cliente.chamadas[0].opcoes).toEqual({ signal: sinal, timeout: 600000 });
    const depois = getUsageTotals().byModel["claude-haiku-5-5"];
    expect(depois.calls - antes.calls).toBe(1);
    // a entrada cobrada inclui o que foi lido e escrito no cache
    expect(depois.promptTokens - antes.promptTokens).toBe(150);
    expect(depois.completionTokens - antes.completionTokens).toBe(40);
  });

  it("recusa vira erro com a categoria, em vez de resposta vazia", async () => {
    // Pela OpenRouter, o Opus devolveu 200 com corpo vazio no ensaio e não havia
    // como saber por quê. Direto, a recusa vem identificada.
    const llm = new ChatAnthropicDireto({
      model: "claude-opus-5-5",
      client: clienteFalso({
        stop_reason: "refusal",
        stop_details: { type: "refusal", category: "cyber" },
        content: [],
        usage: { input_tokens: 10, output_tokens: 0 },
      }),
    });
    await expect(llm.invoke([new HumanMessage("x")])).rejects.toThrow(
      /REFUSAL.*claude-opus-5-5.*cyber/
    );
  });

  it("resposta cortada pelo teto de saída volta como texto, para o aproveitamento parcial de sempre", async () => {
    const llm = new ChatAnthropicDireto({
      model: "claude-sonnet-5-5",
      client: clienteFalso({ ...respostaOk, stop_reason: "max_tokens" }),
    });
    const r = await llm.invoke([new HumanMessage("x")]);
    expect(r.stop_reason).toBe("max_tokens");
    expect(r.content).toBe('{"a":1}');
  });

  it("createLLM entrega o cliente direto, apontado para a API e não para um gateway do ambiente", () => {
    const antes = { chave: process.env.ANTHROPIC_API_KEY, base: process.env.ANTHROPIC_BASE_URL };
    process.env.ANTHROPIC_API_KEY = "chave-ficticia-sem-rede";
    // ferramentas como o Claude Code exportam esta variável; o experimento não pode segui-la
    process.env.ANTHROPIC_BASE_URL = "https://gateway.invalido.example";
    try {
      const llm = createLLM({
        provider: "anthropic",
        model: "claude-haiku-5-5",
        effort: "low",
        timeoutMs: 600000,
      });
      expect(llm).toBeInstanceOf(ChatAnthropicDireto);
      expect(llm._stiProvider).toBe("anthropic");
      expect(llm._stiHardTimeoutMs).toBe(600000);
      expect(llm.client.baseURL).toBe("https://api.anthropic.com");
      expect(llm.effort).toBe("low");
    } finally {
      for (const [k, v] of [
        ["ANTHROPIC_API_KEY", antes.chave],
        ["ANTHROPIC_BASE_URL", antes.base],
      ]) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it("sem a chave, createLLM falha em vez de trocar de modelo em silêncio", () => {
    const antes = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      expect(() => createLLM({ provider: "anthropic", model: "claude-opus-5-5" })).toThrow(
        /ANTHROPIC_API_KEY/
      );
      // e o executor cobra a chave logo no começo, quando o modelo é direto
      const or = process.env.OPENROUTER_API_KEY;
      process.env.OPENROUTER_API_KEY = or || "ficticia";
      try {
        expect(() => exigirAmbiente([modelo("claude-opus-5.5")])).toThrow(/ANTHROPIC_API_KEY/);
        expect(() => exigirAmbiente([modelo("gpt-6-luna")])).not.toThrow();
      } finally {
        if (or === undefined) delete process.env.OPENROUTER_API_KEY;
      }
    } finally {
      if (antes !== undefined) process.env.ANTHROPIC_API_KEY = antes;
    }
  });
});

describe("cada chave tem o seu saldo e o seu teto", () => {
  it("o custo dos modelos Claude vai para a Anthropic; o resto, o juiz inclusive, para a OpenRouter", () => {
    const uso = {
      custoEstimadoUSD: 0.03,
      porModelo: {
        "claude-haiku-5-5": { costUSD: 0.02 },
        "z-ai/glm-4.5": { costUSD: 0.01 },
      },
    };
    expect(custoPorSaldo(uso)).toEqual({ anthropic: 0.02, openrouter: 0.01 });
    expect(
      custoPorSaldo({ custoEstimadoUSD: 0.5, porModelo: { "openai/gpt-6-luna": { costUSD: 0.5 } } })
    ).toEqual({
      anthropic: 0,
      openrouter: 0.5,
    });
    // sem o detalhe por modelo, tudo conta na OpenRouter
    expect(custoPorSaldo({ custoEstimadoUSD: 1 })).toEqual({ anthropic: 0, openrouter: 1 });
    expect(custoPorSaldo(null)).toEqual({ anthropic: 0, openrouter: 0 });
  });

  it("o teto padrão da Anthropic é US$ 25, e a chave dela só é exigida quando o plano a usa", () => {
    const o = lerOpcoes(["--plano", "equivalentes", "--destino", "/dados/c"]);
    expect(o.tetoAnthropicUSD).toBe(25);
    expect(
      lerOpcoes(["--plano", "equivalentes", "--teto-anthropic-usd", "12"]).tetoAnthropicUSD
    ).toBe(12);
    const base = { resultsDir, temChave: true, codigo: { sujo: false } };
    expect(impedimentos(o, { ...base, precisaAnthropic: true, temChaveAnthropic: true })).toEqual(
      []
    );
    expect(
      impedimentos(o, { ...base, precisaAnthropic: true, temChaveAnthropic: false })[0]
    ).toMatch(/chave da Anthropic/);
    expect(impedimentos(o, { ...base, precisaAnthropic: false, temChaveAnthropic: false })).toEqual(
      []
    );
  });
});

describe("recusa do modelo é resposta, não falha de infraestrutura (ensaio de 12/12/2026)", () => {
  // No ensaio direto na Anthropic, o Opus 5.5 recusou o agente 3a nas duas
  // tentativas, com a categoria reasoning_extraction. A segunda tentativa só
  // serviu para pagar de novo os outros dois agentes.
  const recusa = {
    agent: "agent3a_advanced",
    error: "REFUSAL: o modelo claude-opus-5-5 recusou a requisição (reasoning_extraction)",
  };

  it("reconhece a recusa entre os motivos de queda no modelo reserva", () => {
    expect(recusaEm([recusa])).toMatch(/agent3a_advanced: REFUSAL.*reasoning_extraction/);
    expect(
      recusaEm([{ agent: "agent3b_atrisk", error: "HARD_TIMEOUT_150000ms:agent3b_atrisk" }])
    ).toBeNull();
    expect(recusaEm([])).toBeNull();
    expect(recusaEm(undefined)).toBeNull();
  });

  it("réplica recusada não é refeita; a que caiu por tempo limite continua sendo", async () => {
    let chamadas = 0;
    const recusada = await comNovaTentativa(async () => {
      chamadas++;
      return { estado: "ok", contaminadoPorFallback: true, recusa: recusaEm([recusa]) };
    });
    expect(chamadas).toBe(1);
    expect(recusada.tentativas).toBe(1);

    chamadas = 0;
    const porTempo = await comNovaTentativa(async () => {
      chamadas++;
      return { estado: "ok", contaminadoPorFallback: true, recusa: null };
    });
    expect(chamadas).toBe(2);
    expect(porTempo.tentativas).toBe(2);
  });
});
