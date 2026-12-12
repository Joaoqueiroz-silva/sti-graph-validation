/**
 * juiz-posterior.test.mjs — o Q5 julgado depois da geração (Emenda 8, 2026-12-12).
 *
 * A rodada de 12/12/2026 gerou sem julgar. Estes testes travam o que o julgamento
 * posterior promete:
 *
 *   - uma resposta errada escrita é julgada UMA vez e vale para todo modelo que
 *     a propôs;
 *   - o Q5 que sai daqui é o que o juiz embutido daria com o mesmo juiz;
 *   - resposta sem veredito (recusa, erro, texto sem JSON) fica NÃO JULGADA, não
 *     vira "inválido";
 *   - um lote enviado é retomado, nunca reenviado (reenviar paga duas vezes);
 *   - a fila ao vivo para no teto e continua de onde parou.
 *
 * Nada aqui chama modelo: o juiz e o cliente de lote são de mentira.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import {
  JUIZES,
  LIMIAR_DO_JUIZ,
  familiaDoGerador,
  chaveDoVeredito,
  lerGrupos,
  montarTrabalho,
  referenciaDoCorpus,
  lerLinhas,
  referenciaEmArquivo,
  referenciaDeArquivo,
  custoUSD,
  pedidoDeLote,
  lerResultadoDeLote,
  julgarEmLote,
  julgarAoVivo,
  julgamentosDoProblema,
  q5PorModelo,
  validadeDoJuizNaCampanha,
  diferencaDeQ5,
  concordanciaEntreJuizes,
} from "../src/juiz-posterior.mjs";
import {
  julgarProblema,
  configDoJuiz,
  mensagensDoJuiz,
  interpretarVeredito,
} from "../src/judge.js";
import { lerOpcoes, impedimentos, espalhar } from "../julgar-campanha.mjs";
import { resumirJuiz, juizEmMarkdown } from "../src/resumir-juiz.mjs";

const temCorpus = fs.existsSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "dominio_05_fatores_escala_percentuais_8_12",
    "FinalBRDs"
  )
);

const P1 = {
  caso: "p1",
  problema: "Quanto é metade de um meio?",
  respostaCorreta: "1/4",
  conceituais: ["1/2", "1"],
  contextoInterface: "A tela tem 2 campo(s): num, den.",
};
const P2 = {
  caso: "p2",
  problema: "Quanto é 3 vezes 4?",
  respostaCorreta: "12",
  conceituais: ["7"],
  contextoInterface: "A tela tem 1 campo(s): resp.",
};
const referencia = () =>
  new Map([
    ["p1", P1],
    ["p2", P2],
  ]);

/** Escreve um arquivo de grupo mínimo, com o que o julgamento posterior lê. */
function gravarGrupo(dir, { dominio = "9_99", modelo, amostra = false, problemas }) {
  const dados = {
    manifesto: {
      dominio,
      modeloPretendido: { id: modelo },
      replicas: amostra ? 1 : 3,
      amostra: amostra ? { casos: problemas.map((p) => p.caso) } : null,
    },
    agregado: {},
    resultados: problemas.map((p) => ({
      caso: p.caso,
      estado: "ok",
      envelopeA: { problem: p.problema, correctAnswer: p.respostaCorreta },
      uniaoDeReplicas: { extras: p.extras },
    })),
  };
  fs.writeFileSync(path.join(dir, `${dominio}-tela-${modelo}.json`), JSON.stringify(dados));
}

function campanha() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "juiz-posterior-"));
  gravarGrupo(dir, {
    modelo: "gpt-6-luna",
    problemas: [
      { ...P1, extras: ["3/4", "2", "9/9"] },
      { ...P2, extras: ["34", "1"] },
    ],
  });
  gravarGrupo(dir, {
    modelo: "claude-haiku-5.5",
    problemas: [
      { ...P1, extras: ["3/4", "5"] },
      { ...P2, extras: ["34"] },
    ],
  });
  gravarGrupo(dir, {
    modelo: "claude-sonnet-5.5",
    amostra: true,
    problemas: [{ ...P1, extras: ["8"] }],
  });
  return dir;
}

/** Um juiz de mentira que discrimina: só reprova o que está na lista. */
const RUINS = new Set(["9/9", "987654", "-1/4", "2/8", "1/4", "24/2", "-1012", "12"]);
const juizBom = (candidato) => ({
  valid: !RUINS.has(String(candidato)),
  category: RUINS.has(String(candidato)) ? "implausivel" : "valida_conceitual",
  reason: "teste",
});
const vereditosDe = (trabalho, juiz) =>
  new Map(
    trabalho.pedidos.map((p) => [p.chave, { chave: p.chave, ...juiz(p.candidato, p.problemaKey) }])
  );

describe("uma resposta escrita, um veredito", () => {
  it("a mesma resposta proposta por dois modelos vira um pedido só", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const dePedidos = t.pedidos.filter((p) => p.problemaKey === "9_99/p1" && p.candidato === "3/4");
    expect(dePedidos).toHaveLength(1);
    const c = t.problemas.get("9_99/p1").candidatos.get("3/4");
    expect([...c.proponentes].sort()).toEqual(["claude-haiku-5.5", "gpt-6-luna"]);
    // nenhuma chave repetida na fila inteira
    expect(new Set(t.pedidos.map((p) => p.chave)).size).toBe(t.pedidos.length);
  });

  it("os controles do problema entram uma vez, e não uma vez por modelo", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const p1 = t.pedidos.filter((p) => p.problemaKey === "9_99/p1").map((p) => p.candidato);
    // extras únicos (3/4, 2, 9/9, 5, 8), especialista (1/2, 1) e quatro distratores
    expect(p1.sort()).toEqual(
      ["3/4", "2", "9/9", "5", "8", "1/2", "1", "987654", "1/4", "2/8", "-1/4"].sort()
    );
  });

  it("para se o enunciado gravado não casa com o corpus de hoje", () => {
    const outra = () =>
      new Map([
        ["p1", { ...P1, problema: "outro enunciado" }],
        ["p2", P2],
      ]);
    expect(() => montarTrabalho(lerGrupos(campanha()), { referencia: outra })).toThrow(
      /não casa com o que/
    );
  });

  it("--so-amostra fica só com os problemas que rodaram por sorteio", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia, soAmostra: true });
    expect([...t.problemas.keys()]).toEqual(["9_99/p1"]);
    // o problema da sondagem leva os itens de TODOS os modelos que o mediram
    expect([...t.problemas.get("9_99/p1").porModelo.keys()].sort()).toEqual([
      "claude-haiku-5.5",
      "claude-sonnet-5.5",
      "gpt-6-luna",
    ]);
  });

  it("a referência guardada em arquivo refaz o mesmo trabalho, sem o corpus", () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const arq = path.join(dir, "referencia-do-corpus.json");
    fs.writeFileSync(arq, JSON.stringify(referenciaEmArquivo(t)));
    const deArquivo = montarTrabalho(lerGrupos(dir), { referencia: referenciaDeArquivo(arq) });
    expect(deArquivo.pedidos).toEqual(t.pedidos);
    expect(deArquivo.problemas.get("9_99/p1").conceituais).toEqual(P1.conceituais);
    expect(() => referenciaDeArquivo(arq)("0_00")).toThrow(/não tem o pacote/);
  });

  // O corpus do especialista é material de terceiros e não acompanha a cópia
  // pública do instrumento: lá este teste é pulado, e os demais não dependem dele.
  it.skipIf(!temCorpus)("lê o corpus de verdade: erros do especialista e descrição da tela", () => {
    const ref = referenciaDoCorpus("8_12");
    expect(ref.size).toBeGreaterThan(10);
    const cookies = ref.get("cookies");
    expect(cookies.conceituais.length).toBeGreaterThan(0);
    expect(cookies.contextoInterface).toMatch(/A tela tem \d+ campo/);
    expect(cookies.problema.length).toBeGreaterThan(20);
  });
});

describe("o Q5 daqui é o do juiz embutido", () => {
  it("mesmo juiz, mesmo Q5 e mesma validade que `julgarProblema`", async () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const vereditos = vereditosDe(t, juizBom);
    const reg = t.problemas.get("9_99/p1");
    const depois = julgamentosDoProblema(reg, "gpt-6-luna", vereditos);

    const embutido = await julgarProblema({
      problema: P1.problema,
      respostaCorreta: P1.respostaCorreta,
      extrasRobo: ["3/4", "2", "9/9"],
      conceituaisEspecialista: P1.conceituais,
      opts: { judge: async (_p, _r, cand) => ({ candidate: cand, ...juizBom(cand) }) },
    });
    expect(depois.extras.k / depois.extras.n).toBeCloseTo(embutido.q5.value, 3);
    expect(depois.julgamentos.map((j) => [j.candidate, j.source, j.valid])).toEqual(
      embutido.julgamentos.map((j) => [j.candidate, j.source, j.valid])
    );
  });

  it("taxa pooled por modelo, com o denominador só do que foi julgado", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const vereditos = vereditosDe(t, juizBom);
    vereditos.delete(chaveDoVeredito("9_99/p2", "34")); // um extra sem veredito
    const luna = q5PorModelo(t, vereditos).find((l) => l.modelo === "gpt-6-luna");
    // p1: 3/4 e 2 válidos, 9/9 não; p2: "1" válido, "34" sem veredito
    expect(luna.extrasJulgados).toBe(4);
    expect(luna.extrasValidos).toBe(3);
    expect(luna.extrasNaoJulgados).toBe(1);
    expect(luna.q5.p).toBe(0.75);
    expect(luna.q5.lower).toBeLessThan(0.75);
  });

  it("a guarda por âncora derruba a forma equivalente mesmo com o juiz aprovando", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const carimbo = vereditosDe(t, () => ({ valid: true, category: "valida_conceitual" }));
    const j = julgamentosDoProblema(t.problemas.get("9_99/p1"), "gpt-6-luna", carimbo);
    const eq = j.julgamentos.find((x) => x.source === "distrator-equivalente");
    expect(eq.cru.valid).toBe(true);
    expect(eq.valid).toBe(false);
  });
});

describe("a validade do juiz, medida nos controles", () => {
  it("um juiz-carimbo não passa na regra de leitura", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const v = validadeDoJuizNaCampanha(
      t,
      vereditosDe(t, () => ({ valid: true, category: "valida_conceitual" }))
    );
    expect(v.rejeicaoAbsurdoEImpossivel.p).toBe(0);
    expect(v.aprovacaoEspecialista.p).toBe(1);
    expect(v.passaNoLimiar).toBe(false);
  });

  it("um juiz que discrimina passa, e cada controle conta uma vez por problema", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const v = validadeDoJuizNaCampanha(t, vereditosDe(t, juizBom));
    // dois problemas: 2 absurdos + 2 impossíveis, 3 erros do especialista
    expect(v.rejeicaoAbsurdoEImpossivel.n).toBe(4);
    expect(v.aprovacaoEspecialista.n).toBe(3);
    expect(v.rejeicaoAbsurdoEImpossivel.p).toBeGreaterThanOrEqual(LIMIAR_DO_JUIZ.rejeicaoSemGuarda);
    expect(v.passaNoLimiar).toBe(true);
  });
});

describe("resposta sem veredito não vira inválido", () => {
  const ok = (texto, extra = {}) => ({
    custom_id: "x",
    result: {
      type: "succeeded",
      message: {
        model: "claude-opus-5-5",
        stop_reason: "end_turn",
        content: [
          { type: "thinking", thinking: "" },
          { type: "text", text: texto },
        ],
        usage: { input_tokens: 700, output_tokens: 90 },
        ...extra,
      },
    },
  });

  it("JSON com `valid` vira veredito, com o uso de tokens", () => {
    const r = lerResultadoDeLote(
      ok(
        '{"valid": true, "category": "valida_conceitual", "misconceptionName": "soma", "reason": "ok"}'
      ),
      "3/4"
    );
    expect(r.veredito).toMatchObject({
      candidate: "3/4",
      valid: true,
      category: "valida_conceitual",
    });
    expect(r.uso).toEqual({ entrada: 700, saida: 90 });
  });

  it("texto sem JSON, recusa e erro ficam como falha", () => {
    expect(lerResultadoDeLote(ok("não sei dizer"), "3/4").falha).toMatch(/sem veredito em JSON/);
    const recusa = lerResultadoDeLote(
      ok("", { stop_reason: "refusal", stop_details: { category: "reasoning_extraction" } }),
      "3/4"
    );
    expect(recusa.falha).toBe("recusa do juiz (reasoning_extraction)");
    expect(recusa.veredito).toBeUndefined();
    const erro = lerResultadoDeLote(
      {
        result: {
          type: "errored",
          error: { error: { type: "overloaded_error", message: "cheio" } },
        },
      },
      "3/4"
    );
    expect(erro.falha).toMatch(/lote: errored \(overloaded_error: cheio\)/);
    expect(lerResultadoDeLote({ result: { type: "expired" } }, "3/4").falha).toMatch(/expired/);
  });

  it("`interpretarVeredito` devolve null quando não há o campo `valid`", () => {
    expect(interpretarVeredito('{"category": "implausivel"}', "1")).toBeNull();
    expect(interpretarVeredito("", "1")).toBeNull();
    expect(interpretarVeredito('{"valid": false, "category": "impossivel"}', "1").valid).toBe(
      false
    );
  });
});

describe("o pedido de lote é a requisição da chamada ao vivo", () => {
  it("leva o mesmo texto, raciocínio adaptativo, esforço baixo e nenhuma temperatura", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const p = t.pedidos.find((x) => x.candidato === "3/4");
    const pedido = pedidoDeLote(p, t.problemas.get(p.problemaKey), JUIZES["opus-5.5"], "l1-0");
    const msgs = mensagensDoJuiz(P1.problema, P1.respostaCorreta, "3/4", P1.contextoInterface);
    expect(pedido.custom_id).toBe("l1-0");
    expect(pedido.params.model).toBe("claude-opus-5-5");
    expect(pedido.params.max_tokens).toBe(4000);
    expect(pedido.params.thinking).toEqual({ type: "adaptive" });
    expect(pedido.params.output_config).toEqual({ effort: "low" });
    expect(pedido.params.system[0].text).toBe(msgs.system);
    expect(pedido.params.messages).toEqual([{ role: "user", content: msgs.user }]);
    expect(pedido.params).not.toHaveProperty("temperature");
    expect(pedido.params).not.toHaveProperty("fallbacks");
  });

  it("o juiz da Anthropic leva o esforço; o GLM sem raciocínio desliga o raciocínio", () => {
    const opus = configDoJuiz({ juiz: JUIZES["opus-5.5"] });
    expect(opus).toMatchObject({ provider: "anthropic", model: "claude-opus-5-5", effort: "low" });
    expect(opus.modelKwargs).toBeUndefined();
    const glm = configDoJuiz({ juiz: JUIZES["glm-4.5"] });
    expect(glm.modelKwargs).toEqual({ reasoning: { enabled: false } });
    const glmR = configDoJuiz({ juiz: JUIZES["glm-4.5-raciocinando"] });
    expect(glmR.modelKwargs).toBeUndefined();
    expect(glmR.maxTokens).toBe(20000);
  });

  it("a família do gerador sai do id do experimento", () => {
    expect(familiaDoGerador("claude-haiku-5.5")).toBe("anthropic");
    expect(familiaDoGerador("claude-sonnet-5.5")).toBe("anthropic");
    expect(familiaDoGerador("gpt-6-luna")).toBe("openai");
    expect(familiaDoGerador("gemini-4-neon")).toBe("google");
    expect(JUIZES["opus-5.5"].familia).toBe("anthropic");
  });
});

/** Cliente de lote de mentira: responde na hora, com o juiz que receber. */
function clienteFalso(juiz, { recusar = new Set() } = {}) {
  const lotes = new Map();
  const chamadas = { create: 0, retrieve: 0, pedidos: [] };
  return {
    chamadas,
    lotes,
    messages: {
      batches: {
        create: async ({ requests }) => {
          chamadas.create++;
          chamadas.pedidos.push(requests.length);
          const id = `msgbatch_${lotes.size + 1}`;
          lotes.set(id, requests);
          return { id, processing_status: "in_progress" };
        },
        retrieve: async (id) => {
          chamadas.retrieve++;
          return { id, processing_status: "ended", request_counts: { processing: 0 } };
        },
        results: async (id) =>
          (async function* () {
            for (const req of lotes.get(id)) {
              const cand = req.params.messages[0].content.match(/avalie só esta\): (.*)\n/)[1];
              if (recusar.has(cand)) {
                yield {
                  custom_id: req.custom_id,
                  result: {
                    type: "succeeded",
                    message: {
                      stop_reason: "refusal",
                      stop_details: { category: "reasoning_extraction" },
                      content: [],
                      usage: { input_tokens: 600, output_tokens: 5 },
                    },
                  },
                };
                continue;
              }
              yield {
                custom_id: req.custom_id,
                result: {
                  type: "succeeded",
                  message: {
                    model: "claude-opus-5-5",
                    stop_reason: "end_turn",
                    content: [{ type: "text", text: JSON.stringify(juiz(cand)) }],
                    usage: { input_tokens: 600, output_tokens: 100 },
                  },
                },
              };
            }
          })(),
      },
    },
  };
}

describe("julgamento em lote", () => {
  it("envia o que falta, grava os vereditos e conta o custo pela metade", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const pasta = path.join(dir, "juiz", "opus-5.5");
    const cliente = clienteFalso(juizBom);
    const r = await julgarEmLote({
      pasta,
      trabalho: t,
      juiz: JUIZES["opus-5.5"],
      cliente,
      intervaloMs: 0,
    });
    expect(cliente.chamadas.create).toBe(1);
    expect(r.vereditos).toBe(t.pedidos.length);
    expect(r.comVeredito).toBe(t.pedidos.length);
    const n = t.pedidos.length;
    expect(r.custoEstimadoUSD).toBeCloseTo(((n * 600 * 4 + n * 100 * 20) / 1e6) * 0.5, 6);
    expect(custoUSD(JUIZES["opus-5.5"], 1e6, 1e6)).toBe(24);
    const gravados = lerLinhas(path.join(pasta, "vereditos.jsonl"));
    expect(gravados.get(chaveDoVeredito("9_99/p1", "9/9")).valid).toBe(false);
    expect(gravados.get(chaveDoVeredito("9_99/p1", "3/4"))).toMatchObject({
      valid: true,
      modo: "lote",
    });
  });

  it("rodar de novo não envia nada: o que tem veredito não é pedido outra vez", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const pasta = path.join(dir, "juiz", "opus-5.5");
    const cliente = clienteFalso(juizBom);
    const args = { pasta, trabalho: t, juiz: JUIZES["opus-5.5"], cliente, intervaloMs: 0 };
    await julgarEmLote(args);
    const de_novo = await julgarEmLote(args);
    expect(cliente.chamadas.create).toBe(1);
    expect(de_novo.enviados).toBe(0);
  });

  it("um lote enviado e não recolhido é RETOMADO, não reenviado", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const pasta = path.join(dir, "juiz", "opus-5.5");
    fs.mkdirSync(pasta, { recursive: true });
    // estado deixado por um processo que caiu depois de enviar
    const cliente = clienteFalso(juizBom);
    const pedidos = t.pedidos.map((p, k) => ({ ...p, custom_id: `l1-${k}` }));
    const { id } = await cliente.messages.batches.create({
      requests: pedidos.map((p) =>
        pedidoDeLote(p, t.problemas.get(p.problemaKey), JUIZES["opus-5.5"], p.custom_id)
      ),
    });
    fs.writeFileSync(
      path.join(pasta, "lotes.json"),
      JSON.stringify([{ id, estado: "enviado", enviadoEm: "x", pedidos }])
    );
    const r = await julgarEmLote({
      pasta,
      trabalho: t,
      juiz: JUIZES["opus-5.5"],
      cliente,
      intervaloMs: 0,
    });
    expect(cliente.chamadas.create).toBe(1); // só o envio original
    expect(r.comVeredito).toBe(t.pedidos.length);
    expect(JSON.parse(fs.readFileSync(path.join(pasta, "lotes.json"), "utf8"))[0].estado).toBe(
      "recolhido"
    );
  });

  it("recusa fica em falhas.jsonl e só volta com repetirFalhas", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const pasta = path.join(dir, "juiz", "opus-5.5");
    const cliente = clienteFalso(juizBom, { recusar: new Set(["3/4"]) });
    const args = { pasta, trabalho: t, juiz: JUIZES["opus-5.5"], cliente, intervaloMs: 0 };
    const r1 = await julgarEmLote(args);
    expect(r1.falhas).toBe(1);
    expect(r1.comVeredito).toBe(t.pedidos.length - 1);
    const falhas = lerLinhas(path.join(pasta, "falhas.jsonl"));
    expect(falhas.get(chaveDoVeredito("9_99/p1", "3/4")).motivo).toMatch(/recusa do juiz/);
    await julgarEmLote(args);
    expect(cliente.chamadas.create).toBe(1); // a recusa não é reenviada sozinha
    await julgarEmLote({ ...args, repetirFalhas: true });
    expect(cliente.chamadas.create).toBe(2);
    expect(cliente.chamadas.pedidos[1]).toBe(1); // só o pedido que falhou
    // o Q5 do modelo conta a recusa como não julgada, não como inválida
    const luna = q5PorModelo(t, lerLinhas(path.join(pasta, "vereditos.jsonl"))).find(
      (l) => l.modelo === "gpt-6-luna"
    );
    expect(luna.extrasNaoJulgados).toBe(1);
  });

  it("não aceita lote para juiz que não é da Anthropic", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    await expect(
      julgarEmLote({
        pasta: dir,
        trabalho: t,
        juiz: JUIZES["glm-4.5"],
        cliente: clienteFalso(juizBom),
      })
    ).rejects.toThrow(/só existe para a Anthropic/);
  });
});

describe("julgamento ao vivo", () => {
  it("para no teto, guarda o que julgou e continua de onde parou", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const pasta = path.join(dir, "juiz", "glm-4.5-raciocinando");
    let gasto = 0;
    const chamar = async (p) => {
      gasto += 0.01;
      return { veredito: { candidate: p.candidato, ...juizBom(p.candidato) } };
    };
    const args = { pasta, trabalho: t, juiz: JUIZES["glm-4.5-raciocinando"], chamar, paralelo: 1 };
    const r1 = await julgarAoVivo({ ...args, tetoUSD: 0.05, custoAteAqui: () => gasto });
    expect(r1.parouNoTeto).toBe(true);
    expect(r1.vereditos).toBe(5);
    gasto = 0;
    const r2 = await julgarAoVivo({ ...args, tetoUSD: 100, custoAteAqui: () => gasto });
    expect(r2.parouNoTeto).toBe(false);
    expect(r2.vereditos).toBe(t.pedidos.length - 5);
    expect(r2.comVeredito).toBe(t.pedidos.length);
  });

  it("erro e resposta sem veredito viram falha, e não derrubam a fila", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const pasta = path.join(dir, "juiz", "glm-4.5-raciocinando");
    const chamar = async (p) => {
      if (p.candidato === "3/4") throw new Error("tempo esgotado");
      if (p.candidato === "5") return { falha: "resposta do juiz sem veredito em JSON" };
      return { veredito: { candidate: p.candidato, ...juizBom(p.candidato) } };
    };
    const r = await julgarAoVivo({
      pasta,
      trabalho: t,
      juiz: JUIZES["glm-4.5-raciocinando"],
      chamar,
    });
    expect(r.falhas).toBe(2);
    expect(r.vereditos).toBe(t.pedidos.length - 2);
    const falhas = lerLinhas(path.join(pasta, "falhas.jsonl"));
    expect(falhas.get(chaveDoVeredito("9_99/p1", "3/4")).motivo).toBe(
      "erro do juiz: tempo esgotado"
    );
  });

  it("--ensaio: `limite` julga só os primeiros da fila", async () => {
    const dir = campanha();
    const t = montarTrabalho(lerGrupos(dir), { referencia });
    const r = await julgarAoVivo({
      pasta: path.join(dir, "juiz", "x", "ensaio"),
      trabalho: t,
      juiz: JUIZES["opus-5.5"],
      chamar: async (p) => ({ veredito: { candidate: p.candidato, ...juizBom(p.candidato) } }),
      limite: 3,
    });
    expect(r.vereditos).toBe(3);
  });
});

describe("pares e concordância entre juízes", () => {
  it("diferença das taxas pooled só nos problemas em comum", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const linhas = q5PorModelo(t, vereditosDe(t, juizBom));
    const luna = linhas.find((l) => l.modelo === "gpt-6-luna");
    const sonnet = linhas.find((l) => l.modelo === "claude-sonnet-5.5");
    const d = diferencaDeQ5(sonnet, luna, { iterations: 200 });
    // só o p1 é comum: Sonnet 1/1 válido, Luna 2/3
    expect(d.problemasEmComum).toBe(1);
    expect(d.taxaA).toBe(1);
    expect(d.taxaB).toBe(0.667);
    expect(d.dif).toBe(0.333);
  });

  it("dois juízes idênticos: kappa 1 e nenhum favorecimento", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const v = vereditosDe(t, juizBom);
    const c = concordanciaEntreJuizes(t, v, v, { iterations: 200 });
    expect(c.kappa).toBe(1);
    expect(c.acordo).toBe(1);
    expect(c.favorecimento.did).toBe(0);
    expect(c.tabela.soA + c.tabela.soB).toBe(0);
  });

  it("juiz que aprova só o que a própria família propôs aparece no favorecimento", () => {
    const t = montarTrabalho(lerGrupos(campanha()), { referencia });
    const b = vereditosDe(t, juizBom);
    // "5" e "8" foram propostos só por modelos Claude; "2", "9/9" e "1" só pelo Luna
    const soDaFamilia = new Set(["5", "8"]);
    const a = vereditosDe(t, (cand) => ({ valid: soDaFamilia.has(String(cand)) }));
    const c = concordanciaEntreJuizes(t, a, b, { iterations: 200 });
    expect(c.porOrigem.familia.n).toBe(2);
    expect(c.porOrigem.familia.aprovaA).toBe(1);
    expect(c.porOrigem.fora.n).toBe(3);
    expect(c.porOrigem.fora.aprovaA).toBe(0);
    expect(c.porOrigem.mista.n).toBe(2); // "3/4" e "34": Haiku e Luna
    // B aprova 2 de 2 da família e 2 de 3 de fora; A aprova 2 de 2 e 0 de 3
    expect(c.favorecimento.did).toBeCloseTo(1 - 0 - (1 - 2 / 3), 3);
    expect(c.kappa).toBeLessThan(0.5);
  });
});

describe("o roteiro `julgar-campanha.mjs`", () => {
  it("lê as opções e recusa o que não conhece", () => {
    const o = lerOpcoes([
      "/tmp/x",
      "--juiz",
      "opus-5.5",
      "--ensaio",
      "50",
      "--teto-usd",
      "2",
      "--executar",
    ]);
    expect(o).toMatchObject({
      pasta: "/tmp/x",
      juiz: "opus-5.5",
      ensaio: 50,
      tetoUSD: 2,
      executar: true,
    });
    expect(() => lerOpcoes(["/tmp/x", "--modo", "rapido"])).toThrow(/ao-vivo ou lote/);
    expect(() => lerOpcoes(["/tmp/x", "--inventada"])).toThrow(/opção desconhecida/);
    expect(() => lerOpcoes(["/tmp/x", "--teto-usd", "abc"])).toThrow(/pede um número/);
  });

  it("sem teto, sem chave ou com código sujo, não roda", () => {
    const base = {
      juiz: JUIZES["opus-5.5"],
      modo: "lote",
      faltam: 100,
      codigo: { sujo: false },
      temChave: true,
    };
    const o = lerOpcoes(["/tmp/x", "--juiz", "opus-5.5"]);
    expect(impedimentos(o, base).join(" ")).toMatch(/falta --teto-usd/);
    expect(impedimentos({ ...o, tetoUSD: 30 }, base).join(" ")).toMatch(/--custo-por-veredito/);
    expect(impedimentos({ ...o, tetoUSD: 30, custoPorVeredito: 0.004 }, base)).toEqual([]);
    expect(
      impedimentos(
        { ...o, tetoUSD: 30, custoPorVeredito: 0.004 },
        { ...base, temChave: false }
      ).join(" ")
    ).toMatch(/chave da Anthropic/);
    expect(
      impedimentos(
        { ...o, tetoUSD: 30, custoPorVeredito: 0.004 },
        { ...base, codigo: { sujo: true } }
      ).join(" ")
    ).toMatch(/mudança não gravada/);
  });

  it("lote previsto acima do teto é recusado ANTES de enviar", () => {
    const o = {
      ...lerOpcoes(["/tmp/x", "--juiz", "opus-5.5"]),
      tetoUSD: 10,
      custoPorVeredito: 0.004,
    };
    const p = impedimentos(o, {
      juiz: JUIZES["opus-5.5"],
      modo: "lote",
      faltam: 4550,
      codigo: { sujo: false },
      temChave: true,
    });
    expect(p.join(" ")).toMatch(/passa do teto de US\$ 10/);
  });

  it("lote só existe na Anthropic", () => {
    const o = {
      ...lerOpcoes(["/tmp/x", "--juiz", "glm-4.5"]),
      tetoUSD: 5,
      custoPorVeredito: 0.001,
    };
    const p = impedimentos(o, {
      juiz: JUIZES["glm-4.5"],
      modo: "lote",
      faltam: 10,
      codigo: { sujo: false },
      temChave: true,
    });
    expect(p.join(" ")).toMatch(/só existe na Anthropic/);
  });

  it("o ensaio espalha os pedidos pela fila, em vez de pegar só o começo", () => {
    const fila = Array.from({ length: 100 }, (_, i) => i);
    expect(espalhar(fila, 4)).toEqual([0, 25, 50, 75]);
    expect(espalhar(fila, 500)).toHaveLength(100);
  });
});

describe("as tabelas do Q5", () => {
  it("monta o resumo dos dois juízes a partir dos arquivos", async () => {
    const dir = campanha();
    const grupos = lerGrupos(dir);
    const t = montarTrabalho(grupos, { referencia });
    await julgarEmLote({
      pasta: path.join(dir, "juiz", "opus-5.5"),
      trabalho: t,
      juiz: JUIZES["opus-5.5"],
      cliente: clienteFalso(juizBom),
      intervaloMs: 0,
    });
    const amostra = montarTrabalho(grupos, { referencia, soAmostra: true });
    await julgarAoVivo({
      pasta: path.join(dir, "juiz", "glm-4.5-raciocinando"),
      trabalho: amostra,
      juiz: JUIZES["glm-4.5-raciocinando"],
      chamar: async (p) => ({ veredito: { candidate: p.candidato, ...juizBom(p.candidato) } }),
    });
    const r = resumirJuiz(dir, {
      principal: "opus-5.5",
      segundo: "glm-4.5-raciocinando",
      referencia,
      iterations: 200,
    });
    expect(r.principal.comVeredito).toBe(r.principal.pedidos);
    expect(r.principal.q5.map((l) => l.modelo)).toEqual([
      "claude-haiku-5.5",
      "claude-sonnet-5.5",
      "gpt-6-luna",
    ]);
    expect(r.principal.validade.passaNoLimiar).toBe(true);
    expect(r.segundo.problemas).toBe(1);
    expect(r.segundo.concordancia.kappa).toBe(1);
    const md = juizEmMarkdown(r);
    expect(md).toMatch(/### Q5 por modelo/);
    expect(md).toMatch(/O juiz principal favorece a própria família\?/);
    expect(md).toMatch(/claude-sonnet-5.5 − claude-haiku-5.5/);
  });
});
