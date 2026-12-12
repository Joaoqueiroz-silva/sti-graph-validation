/**
 * q4-enderecamento.test.mjs — leitura de sensibilidade do Q4 (Emenda 8, E8.6).
 *
 * Achado de 12/12/2026: o Sonnet 5.5 tirou 46% no Q4 porque a régua de "fala com
 * o aluno" (C3) só conhece 13 imperativos. As mensagens abaixo são da própria
 * rodada. O que estes testes travam: a releitura é mais larga, mas não aprova
 * nota impessoal nem mensagem sem substância, e não mexe no Q4 registrado.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import {
  imperativoAmpliado,
  aberturaOuPergunta,
  leiturasDoItem,
  taxasDoGrafo,
  relerQ4,
  q4EmMarkdown,
} from "../src/q4-enderecamento.mjs";

/** Um item como a rodada grava: o C3 do instrumento reprovou todos estes. */
const item = (texto, extra = {}) => ({
  texto,
  c1: texto.length >= 20,
  c3: false,
  c4: true,
  ...extra,
});

describe("imperativos que a lista do instrumento não tem", () => {
  it("reconhece os que o Sonnet usou", () => {
    expect(imperativoAmpliado("Boa tentativa! Veja quanto vale cada espaço entre 0 e 1.")).toBe(
      true
    );
    expect(imperativoAmpliado("Pense em multiplicar.")).toBe(true);
    expect(imperativoAmpliado("Boa tentativa! Releia a pergunta final.")).toBe(true);
    expect(imperativoAmpliado("Faça o mesmo que no denominador.")).toBe(true);
  });

  it("infinitivo e afirmação impessoal não são endereçamento", () => {
    expect(imperativoAmpliado("Reler a pergunta")).toBe(false);
    expect(imperativoAmpliado("Ligar denom ao denominador correto")).toBe(false);
    expect(imperativoAmpliado("Escalar é multiplicar.")).toBe(false);
    expect(imperativoAmpliado("A pizza continua com 20 fatias; só a parte é metade de uma.")).toBe(
      false
    );
  });

  it("não conta palavra que também é substantivo ou de outra língua", () => {
    expect(imperativoAmpliado("Some of the parts are missing from the total.")).toBe(false);
    expect(imperativoAmpliado("O teste da proporção mostra outro resultado.")).toBe(false);
    expect(imperativoAmpliado("A escolha da operação foi divisão.")).toBe(false);
  });
});

describe("abertura dirigida ao aluno e pergunta direta (S2)", () => {
  it("elogio de abertura e pergunta contam", () => {
    expect(
      aberturaOuPergunta("Boa tentativa! O fator conta quantas vezes o grupo se repete.")
    ).toBe(true);
    expect(aberturaOuPergunta("Quase!")).toBe(true);
    expect(aberturaOuPergunta("Ótimo ter igualado! Melhor compra é pagar mais ou menos?")).toBe(
      true
    );
    expect(aberturaOuPergunta("Cuidado com a unidade.")).toBe(true);
  });

  it("afirmação seca continua de fora", () => {
    expect(aberturaOuPergunta("O preço acompanha.")).toBe(false);
    expect(aberturaOuPergunta("Mesma operação.")).toBe(false);
  });
});

describe("as três leituras de uma mensagem", () => {
  it("S1 aprova o imperativo novo; S2 aprova também a abertura", () => {
    expect(
      leiturasDoItem(item("Boa tentativa! Veja quanto vale cada espaço entre 0 e 1."))
    ).toEqual({
      registrado: false,
      s1: true,
      s2: true,
    });
    expect(leiturasDoItem(item("Boa tentativa! O mesmo fator vale para ambos."))).toEqual({
      registrado: false,
      s1: false,
      s2: true,
    });
  });

  it("mensagem sem substância não passa em leitura nenhuma", () => {
    expect(leiturasDoItem(item("Quase!"))).toEqual({ registrado: false, s1: false, s2: false });
    expect(leiturasDoItem(item("Boa! Aplique."))).toEqual({
      registrado: false,
      s1: false,
      s2: false,
    });
  });

  it("mensagem que entrega a resposta não passa em leitura nenhuma", () => {
    const l = leiturasDoItem(item("Boa tentativa! Veja que a resposta é 12.", { c4: false }));
    expect(l).toEqual({ registrado: false, s1: false, s2: false });
  });

  it("o que o instrumento já aprovava continua aprovado nas três", () => {
    const l = leiturasDoItem(item("Você usou o 7 corretamente na divisão!", { c3: true }));
    expect(l).toEqual({ registrado: true, s1: true, s2: true });
  });

  it("a taxa de um grafo é a parte das mensagens aprovadas em cada leitura", () => {
    const t = taxasDoGrafo([
      item("Você usou o 7 corretamente na divisão!", { c3: true }),
      item("Boa tentativa! Veja quanto vale cada espaço entre 0 e 1."),
      item("Boa tentativa! O mesmo fator vale para ambos."),
      item("O preço acompanha a quantidade."),
    ]);
    expect(t).toEqual({ registrado: 0.25, s1: 0.5, s2: 0.75 });
    expect(taxasDoGrafo([])).toBeNull();
  });
});

describe("releitura de uma pasta de campanha", () => {
  function grupo(dir, modelo, replicas) {
    const run = (itens) => {
      const t = taxasDoGrafo(itens);
      return {
        estado: "ok",
        metrics: { q4: { value: Math.round(t.registrado * 1000) / 1000, applicable: true, itens } },
      };
    };
    const dados = {
      manifesto: { dominio: "9_99", modeloPretendido: { id: modelo }, replicas: replicas.length },
      agregado: {},
      resultados: [
        {
          caso: "p1",
          estado: "ok",
          runs: replicas.map(run),
          metrics: {
            q4Especialista: { itens: [item("Try finding the scale factor first.", { c3: true })] },
          },
        },
      ],
    };
    fs.writeFileSync(path.join(dir, `9_99-tela-${modelo}.json`), JSON.stringify(dados));
  }

  it("reproduz o valor gravado, tira a mediana das réplicas e compara os pares", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "q4-"));
    const boa = item("Você usou o 7 corretamente na divisão!", { c3: true });
    const veja = item("Boa tentativa! Veja quanto vale cada espaço entre 0 e 1.");
    const seca = item("O preço acompanha a quantidade.");
    // Sonnet: uma réplica, metade aprovada no registrado, tudo em S1
    grupo(dir, "claude-sonnet-5.5", [[boa, veja]]);
    // Haiku: três réplicas com registrado 1, 0,5 e 0 → mediana 0,5
    grupo(dir, "claude-haiku-5.5", [[boa], [boa, seca], [seca]]);

    const r = relerQ4(dir, { iterations: 200 });
    expect(r.replicasConferidas).toBe(4);
    expect(r.replicasDivergentes).toBe(0);
    const sonnet = r.modelos.find((m) => m.modelo === "claude-sonnet-5.5");
    const haiku = r.modelos.find((m) => m.modelo === "claude-haiku-5.5");
    expect(sonnet).toMatchObject({ registrado: 0.5, s1: 1, s2: 1, mensagens: 2 });
    expect(haiku).toMatchObject({ registrado: 0.5, s1: 0.5, s2: 0.5 });
    expect(sonnet.especialista.registrado).toBe(1);
    const par = r.pares.find((p) => p.a === "claude-sonnet-5.5" && p.b === "claude-haiku-5.5");
    expect(par.problemasEmComum).toBe(1);
    expect(par.registrado.dif).toBe(0);
    expect(par.s1.dif).toBe(0.5);
    expect(q4EmMarkdown(r)).toMatch(/Q4 registrado/);
  });

  it("acusa quando o valor relido não bate com o gravado", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "q4-"));
    const dados = {
      manifesto: { dominio: "9_99", modeloPretendido: { id: "gpt-6-luna" }, replicas: 1 },
      agregado: {},
      resultados: [
        {
          caso: "p1",
          estado: "ok",
          runs: [
            {
              estado: "ok",
              metrics: {
                q4: {
                  value: 0.9,
                  applicable: true,
                  itens: [item("O preço acompanha a quantidade.")],
                },
              },
            },
          ],
          metrics: {},
        },
      ],
    };
    fs.writeFileSync(path.join(dir, "9_99-tela-gpt-6-luna.json"), JSON.stringify(dados));
    expect(relerQ4(dir, { iterations: 50 }).replicasDivergentes).toBe(1);
  });
});
