/**
 * oraculo-ordem-e-variante.test.mjs — regressão da auditoria de 2026-12-12
 * (Emenda 6 do pré-registro).
 *
 * `oraculo-corpus-real.test.mjs` exige que o gabarito tire 1,00 contra ELE
 * MESMO. Esse teste passava, e continua passando, enquanto o instrumento tinha
 * dois defeitos que ele não tem como enxergar, porque os dois somem quando os
 * dois lados da comparação são o mesmo objeto:
 *
 *   ORDEM — o tutor do especialista aceita os passos em mais de uma ordem (o
 *   `.brd` declara isso em `<EdgesGroups>`), e o Q3a só conhecia a ordem da
 *   demonstração. O gabarito percorrido em OUTRA ordem aceita tirava cerca de
 *   66% no 8.12, 79% no 7.15, 75% no 6.27 e 77% no 7.12.
 *
 *   VARIANTE — no 6.18 cada arquivo traz duas variantes do problema, e a
 *   referência era as duas costuradas. O caminho CERTO da variante que o
 *   problema pede tirava no máximo 43,3% em Q3a.
 *
 * O critério de aceite da emenda, declarado antes do conserto, são dois
 * oráculos novos sobre o corpus real:
 *   1. o gabarito em outra ordem que o tutor aceita tem de tirar 1,00;
 *   2. o caminho da variante que o problema pede tem de tirar 1,00.
 * E, para a leitura nova não virar indulgência, o oráculo negativo: contrariar
 * uma ordem que o especialista declarou OBRIGATÓRIA tem de custar ponto.
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseBrd } from "../../parse-ctat-brd.js";
import { projectedPath } from "../../functional-equivalence.js";
import { ordemAceitaSorteada } from "../../ordem-aceita.js";
import {
  construirEnvelopes,
  listarProblemas,
  componentesOcultosNoInicio,
} from "../src/envelopes.js";
import { q2Cobertura, q3aEstados, q3aOrdemAceita } from "../src/metrics.js";
import { mulberry32 } from "../src/stats.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = (nome) => path.resolve(__dirname, "..", nome);

const DESENHO = {
  6.17: dir("dominio_01_fracoes_reta_6_17"),
  6.18: dir("dominio_09_fracoes_equivalentes_6_18"),
  6.27: dir("dominio_07_fatores_escala_6_27"),
  7.12: dir("dominio_08_fatores_conversao_7_12"),
  7.15: dir("dominio_06_raciocinio_proporcional_7_15"),
  8.12: dir("dominio_05_fatores_escala_percentuais_8_12"),
};
const FORA_DO_DESENHO = {
  6.21: dir("dominio_02_fracoes_decimais_percentuais_ii_6_21"),
  8.11: dir("dominio_03_revisao_percentuais_8_11"),
  6.05: dir("dominio_04_fracoes_decimais_percentuais_i_6_05"),
};

const media = (a) => a.reduce((x, y) => x + y, 0) / a.length;

const cache = new Map();
/** Envelopes de todos os problemas de um pacote, na referência pedida. */
function envelopes(pasta, referencia) {
  const k = `${pasta}|${referencia || "emenda-6"}`;
  if (!cache.has(k)) {
    const { casos } = listarProblemas(pasta);
    cache.set(
      k,
      casos.map((c) => ({
        caso: c.caso,
        brdPath: c.brdPath,
        ...construirEnvelopes(c.brdPath, c.manifesto, {
          caso: c.caso,
          camposDaInterface: c.camposDaInterface,
          semantica: c.semantica,
          referencia,
        }),
      }))
    );
  }
  return cache.get(k);
}

/** O gabarito com os passos numa outra ordem: é o "robô" dos oráculos de ordem. */
const naOrdem = (B, ordem) => ({ steps: ordem.map((i) => B.steps[i]) });

// ═══════════════════════════════════════════════════════════════════════════
// ORDEM
// ═══════════════════════════════════════════════════════════════════════════

describe("oráculo de ORDEM — o gabarito em outra ordem que o tutor aceita", () => {
  for (const [id, pasta] of Object.entries(DESENHO)) {
    it(`${id}: tira 1,00 na leitura por ordem aceita, em todos os problemas, e a conta é exata`, () => {
      const rnd = mulberry32(42);
      const falhas = [];
      for (const g of envelopes(pasta)) {
        for (let k = 0; k < 10; k++) {
          const r = q3aOrdemAceita(g.B, naOrdem(g.B, ordemAceitaSorteada(g.B.ordem.precede, rnd)));
          if (!(r.applicable && r.value === 1 && r.exato)) falhas.push(`${g.caso}=${r.value}`);
        }
      }
      expect(falhas).toEqual([]);
    });
  }

  it("o defeito que a emenda nomeia: no Q3a da demonstração o mesmo gabarito NÃO tirava 1,00", () => {
    const antigos = {};
    for (const id of ["8.12", "7.15", "6.27", "7.12"]) {
      const rnd = mulberry32(42);
      const notas = [];
      for (const g of envelopes(DESENHO[id])) {
        for (let k = 0; k < 10; k++) {
          notas.push(
            q3aEstados(g.B, naOrdem(g.B, ordemAceitaSorteada(g.B.ordem.precede, rnd))).value
          );
        }
      }
      antigos[id] = media(notas);
    }
    // medido em 12/12/2026 (ver Emenda 6): 8.12 ≈ 0,66 · 7.15 ≈ 0,79 · 6.27 ≈ 0,75 · 7.12 ≈ 0,77
    for (const id of Object.keys(antigos)) expect(antigos[id], id).toBeLessThan(0.85);
  });

  it("7.15: a tela revela uma linha por vez, e a leitura nova NÃO credita trocar linhas de lugar", () => {
    // O topo do grafo é não ordenado, mas o tutor esconde a linha feita e revela a
    // seguinte (ações de tutor `addClass`/`removeClass hidden`). Cada uma dessas
    // ações é uma barreira: sem elas, a leitura por ordem aceita daria 1,00 a um
    // caminho que nenhum aluno consegue executar na tela.
    for (const g of envelopes(DESENHO["7.15"])) {
      expect(g.usabilidade.barreirasDeVisibilidade, g.caso).toBeGreaterThan(10);
      const r = q3aOrdemAceita(g.B, { steps: g.B.steps.slice().reverse() });
      expect(r.value, g.caso).toBeLessThan(0.7);
    }
  });

  it("oráculo NEGATIVO: contrariar uma ordem que o especialista declarou obrigatória custa ponto", () => {
    // de trás para a frente, onde o grafo declara alguma ordem
    for (const id of ["6.17", "6.18", "6.27", "7.12", "7.15"]) {
      const naoPerderam = envelopes(DESENHO[id])
        .map((g) => ({
          caso: g.caso,
          r: q3aOrdemAceita(g.B, { steps: g.B.steps.slice().reverse() }),
        }))
        .filter((x) => !(x.r.value < 1));
      expect(
        naoPerderam.map((x) => `${id}/${x.caso}=${x.r.value}`),
        id
      ).toEqual([]);
    }
  });

  it("8.12: o grafo inteiro é não ordenado, então até de trás para a frente o gabarito vale 1,00", () => {
    for (const g of envelopes(DESENHO["8.12"])) {
      expect(g.usabilidade.ordemLivre).toBe(true);
      expect(q3aOrdemAceita(g.B, { steps: g.B.steps.slice().reverse() }).value).toBe(1);
    }
  });

  it("sem ordem declarada no grafo, a leitura nova é a conta por passo na ordem em que os passos vêm", () => {
    const esp = {
      steps: [
        { answer: "1", kc: null, actor: "" },
        { answer: "4", kc: null, actor: "" },
        { answer: "4", kc: null, actor: "" },
        { answer: "1/4", kc: null, actor: "" },
      ],
    };
    const robo = { steps: [esp.steps[1], esp.steps[0], esp.steps[2], esp.steps[3]] };
    const r = q3aOrdemAceita(esp, robo);
    expect(r.ordemLivre).toBe(false);
    expect(r.value).toBe(r.naOrdemDaDemonstracao);
    expect(r.value).toBe(0.75);
  });

  it("premissa da leitura adotada: nenhum grupo do corpus é NÃO reentrável", () => {
    // Se este teste quebrar, apareceu um grupo que obriga a terminar o que se
    // começou. A regra do menor grupo comum deixa intercalar e passaria a ser
    // mais permissiva que o tutor: é preciso rever ordem-aceita.js antes de
    // confiar no número.
    for (const pasta of [...Object.values(DESENHO), ...Object.values(FORA_DO_DESENHO)]) {
      for (const g of envelopes(pasta)) {
        expect(g.usabilidade.ordemDeclarada, g.caso).toBe(true);
        expect(g.usabilidade.gruposNaoReentraveis, g.caso).toBe(0);
      }
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// VARIANTE
// ═══════════════════════════════════════════════════════════════════════════

/** A variante que o ENUNCIADO pede, lida do texto: sinal independente do que o instrumento usa. */
function variantePeloEnunciado(texto) {
  const tf = /correct the equal sign/i.test(texto);
  const umaFracao = /is marked on line 1/i.test(texto);
  return tf === umaFracao ? null : tf ? "tf" : "1frac";
}

/** O caminho de uma variante, montado aqui, sem passar pelo instrumento. */
function caminhoDaVariante(brdPath, variante) {
  const corretas = parseBrd(fs.readFileSync(brdPath, "utf8")).edges.filter((e) => e.isCorrect);
  const dests = new Set(corretas.map((e) => e.to));
  const saida = new Map();
  for (const e of corretas) if (!saida.has(e.from)) saida.set(e.from, e);
  let cur = corretas.find((e) => !dests.has(e.from) && String(e.input).trim() === variante);
  const seq = [];
  const vistos = new Set();
  while (cur && !vistos.has(cur.id)) {
    vistos.add(cur.id);
    seq.push(cur);
    cur = saida.get(cur.to);
  }
  return { steps: seq.map((e) => ({ answer: e.input, kc: null, actor: e.actor || "" })) };
}

describe("oráculo de VARIANTE — 6.18, dois problemas no mesmo arquivo", () => {
  const novos = () => envelopes(DESENHO["6.18"]);
  const legados = () => envelopes(DESENHO["6.18"], "legada");
  const escolhida = (g) => {
    const b = g.B.ramos.bifurcacoes[0];
    return String(b.opcoes.find((o) => o.aresta === b.escolhida).input).trim();
  };

  it("a regra da visibilidade inicial decide 20 de 20, dez de cada variante", () => {
    const contagem = {};
    for (const g of novos()) {
      expect(g.usabilidade.bifurcacoes, g.caso).toEqual([
        { tipo: "variante", criterio: "visibilidade-inicial", opcoes: 2 },
      ]);
      contagem[escolhida(g)] = (contagem[escolhida(g)] || 0) + 1;
    }
    expect(contagem).toEqual({ "1frac": 10, tf: 10 });
  });

  it("a variante escolhida pela TELA é a que o ENUNCIADO pede, nos 20 problemas", () => {
    const divergem = novos()
      .map((g) => ({ caso: g.caso, tela: escolhida(g), texto: variantePeloEnunciado(g.A.problem) }))
      .filter((x) => x.tela !== x.texto);
    expect(divergem).toEqual([]);
  });

  it("o caminho da variante que o problema pede tira 1,00 contra a referência", () => {
    const falhas = [];
    for (const g of novos()) {
      const certo = caminhoDaVariante(g.brdPath, variantePeloEnunciado(g.A.problem));
      const a = q3aEstados(g.B, certo).value;
      const b = q3aOrdemAceita(g.B, certo).value;
      if (a !== 1 || b !== 1) falhas.push(`${g.caso}: Q3a=${a} ordem aceita=${b}`);
    }
    expect(falhas).toEqual([]);
  });

  it("o defeito que a emenda nomeia: contra a referência legada esse mesmo caminho ficava abaixo de 60%", () => {
    const notas = legados().map(
      (g) => q3aEstados(g.B, caminhoDaVariante(g.brdPath, variantePeloEnunciado(g.A.problem))).value
    );
    // medido em 12/12/2026: 43,3% (50,0% nos problemas 1frac, 36,7% nos tf)
    expect(media(notas)).toBeLessThan(0.6);
    expect(Math.max(...notas)).toBeLessThan(1);
  });

  it("a referência legada era mais longa em todos os 20: carregava o outro ramo", () => {
    const n = novos();
    legados().forEach((l, i) => {
      expect(projectedPath(l.B).length, l.caso).toBeGreaterThan(projectedPath(n[i].B).length);
      expect(n[i].usabilidade.arestasForaDoCaminho, l.caso).toBeGreaterThan(0);
    });
  });

  it("variante `tf`: o catálogo de erros é o da variante, e quem cobre todos os erros dela tira Q2 = 1,00", () => {
    const n = novos();
    const l = legados();
    let medidos = 0;
    n.forEach((g, i) => {
      expect(g.usabilidade.errosForaDoRamo, g.caso).toBeGreaterThan(0);
      if (escolhida(g) !== "tf") return;
      medidos++;
      expect(g.usabilidade.apto, g.caso).toBe(true);
      const soDaVariante = { misconceptions: g.B.misconceptions.filter((m) => !m.mechanical) };
      expect(q2Cobertura(g.B, soDaVariante).value, g.caso).toBe(1);
      // contra o catálogo legado, o mesmo robô ficava devendo os erros do outro ramo
      expect(q2Cobertura(l[i].B, soDaVariante).value, g.caso).toBeLessThan(1);
    });
    expect(medidos).toBe(10);
  });

  it("variante `1frac`: o único erro conceitual catalogado age na reta que a tela esconde, e o problema fica INAPTO", () => {
    // O especialista autorou "marcar o ponto em `numline2`" nos dez problemas
    // desta variante, e `numline2` está dentro de `line2_1`, que o estado inicial
    // esconde. O aluno não tem como cometer esse erro; além disso o valor dele é
    // o MESMO da resposta certa do passo, que o compilador do robô rejeita por
    // construção. Cobrá-lo era Q2 = 0 garantido. Pelo protocolo (§5), problema
    // sem erro conceitual de referência sai do denominador, com o motivo escrito.
    let inaptos = 0;
    for (const g of novos()) {
      if (escolhida(g) !== "1frac") continue;
      inaptos++;
      expect(g.usabilidade.modeloDeVisibilidade, g.caso).toBe("coerente");
      expect(g.usabilidade.errosEmComponenteOculto, g.caso).toBeGreaterThan(0);
      expect(g.usabilidade.errosConceituaisDistintos, g.caso).toBe(0);
      expect(g.usabilidade.apto, g.caso).toBe(false);
      expect(q2Cobertura(g.B, { misconceptions: [] }).applicable, g.caso).toBe(false);
    }
    expect(inaptos).toBe(10);
  });

  it("o Envelope A só entrega ao robô campos que o aluno daquele problema vê", () => {
    const n = novos();
    const l = legados();
    n.forEach((g, i) => {
      const ocultos = componentesOcultosNoInicio(
        parseBrd(fs.readFileSync(g.brdPath, "utf8")).startMessages,
        DESENHO["6.18"]
      );
      expect(ocultos.size, g.caso).toBeGreaterThan(0);
      expect(
        g.A.components.map((c) => c.id).filter((id) => ocultos.has(id.toLowerCase())),
        g.caso
      ).toEqual([]);
      // o legado entregava os 12 campos, os das duas variantes juntos
      expect(l[i].A.components.length, g.caso).toBe(12);
      expect(g.A.components.length, g.caso).toBeLessThan(12);
    });
  });
});

describe("a emenda só mexe onde havia o defeito", () => {
  for (const id of ["6.17", "6.27", "7.12", "7.15", "8.12"]) {
    it(`${id}: sem bifurcação, referência e Envelope A são idênticos aos de antes`, () => {
      const n = envelopes(DESENHO[id]);
      const l = envelopes(DESENHO[id], "legada");
      n.forEach((g, i) => {
        expect(g.usabilidade.bifurcacoes, g.caso).toEqual([]);
        expect(g.usabilidade.errosEmComponenteOculto, g.caso).toBe(0);
        expect(g.usabilidade.apto, g.caso).toBe(l[i].usabilidade.apto);
        expect(g.B.steps, g.caso).toEqual(l[i].B.steps);
        expect(g.B.misconceptions, g.caso).toEqual(l[i].B.misconceptions);
        expect(g.B.hints, g.caso).toEqual(l[i].B.hints);
        expect(g.A, g.caso).toEqual(l[i].A);
      });
    });
  }

  it("7.15: o modelo de visibilidade não bate com a demonstração, e por isso nada é excluído por ele", () => {
    // O HTML do 7.15 reaproveita ids (a tabela inteira mora dentro de `row1_1`), e
    // o modelo diria que passos que o especialista EXECUTOU estavam escondidos.
    // A guarda desliga as exclusões por visibilidade quando isso acontece.
    for (const g of envelopes(DESENHO["7.15"])) {
      expect(g.usabilidade.modeloDeVisibilidade, g.caso).toBe("incoerente-com-a-demonstracao");
    }
  });

  it("fora do desenho (6.21, 8.11, 6.05): as bifurcações são respostas alternativas do mesmo passo, e deixam de ser anexadas", () => {
    for (const [id, pasta] of Object.entries(FORA_DO_DESENHO)) {
      const n = envelopes(pasta);
      const l = envelopes(pasta, "legada");
      n.forEach((g, i) => {
        expect(g.usabilidade.bifurcacoes.length, `${id}/${g.caso}`).toBeGreaterThan(0);
        expect(
          g.usabilidade.bifurcacoes.every((b) => b.tipo === "resposta-alternativa"),
          `${id}/${g.caso}`
        ).toBe(true);
        expect(projectedPath(g.B).length, `${id}/${g.caso}`).toBeLessThan(
          projectedPath(l[i].B).length
        );
      });
    }
  });
});
