/**
 * oraculo-corpus-real.test.mjs — o oráculo positivo sobre o CORPUS, não sobre
 * uma fixture.
 *
 * `oraculo.test.mjs` já trava os defeitos D1 a D4 num caso sintético de três
 * passos com respostas TODAS DISTINTAS. É por isso que ele passava enquanto o
 * instrumento estava quebrado: num caso de chaves únicas, uma métrica ancorada
 * em chave e uma ancorada em posição dão exatamente o mesmo número.
 *
 * O corpus real não é assim. Medido em 23/08/2026:
 *   - 88,6% dos passos do especialista do 8.12 têm chave repetida (o valor "50"
 *     aparece em quatro campos diferentes da mesma tela, "*" em seis);
 *   - 83,3% dos erros conceituais estão ancorados justamente nesses passos;
 *   - `alinharPassos` devolve Map<chave,chave>, e Map colapsa chave repetida:
 *     das quatro ocorrências de "50" sobra UMA.
 *
 * Resultado: rodando o gabarito CONTRA ELE MESMO nos 43 problemas dos dois
 * domínios efetivamente medidos, Q3a e Q3c dão 1,000 em 43/43, e **Q3b não**:
 * 0,995 no 8.12 (18/19) e 0,979 no 6.17 (21/24). Uma métrica que não dá nota
 * máxima a um grafo idêntico ao gabarito não está medindo posição; está medindo
 * igualdade de valor e chamando isso de posição.
 *
 * Este é o CRITÉRIO DE ACEITE de qualquer conserto do instrumento: seja qual for
 * a mudança, o especialista contra ele mesmo tem que dar 1,00 nos 43. Enquanto
 * este arquivo estiver vermelho, nenhum número de campanha vale.
 */

import { describe, it, expect } from "vitest";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeNeutral } from "../../schema.js";
import { construirEnvelopes, listarProblemas } from "../src/envelopes.js";
import { q3aEstados, q3bErrosNoLugar, q3cDicasNoLugar } from "../src/metrics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DOMINIOS = [
  {
    id: "8.12",
    dir: path.resolve(__dirname, "../dominio_05_fatores_escala_percentuais_8_12"),
    esperados: 19,
  },
  { id: "6.17", dir: path.resolve(__dirname, "../dominio_01_fracoes_reta_6_17"), esperados: 24 },
];

/** O gabarito do especialista, normalizado, servindo aos DOIS lados da métrica. */
function gabaritosDe(dir) {
  const { casos } = listarProblemas(dir);
  return casos.map((c) => {
    const { A, B } = construirEnvelopes(c.brdPath, c.manifesto, {
      caso: c.caso,
      camposDaInterface: c.camposDaInterface,
      semantica: c.semantica,
    });
    return { caso: c.caso, envA: A, grafo: normalizeNeutral(B, { source: "especialista" }) };
  });
}

for (const dom of DOMINIOS) {
  describe(`oráculo positivo no corpus real — domínio ${dom.id}`, () => {
    const gabaritos = gabaritosDe(dom.dir);

    it(`o corpus tem os ${dom.esperados} problemas esperados`, () => {
      expect(gabaritos.length).toBe(dom.esperados);
    });

    it("Q3a dá 1,00 em todos: o caminho do especialista cabe no dele mesmo", () => {
      const falhas = gabaritos
        .map((g) => ({ caso: g.caso, r: q3aEstados(g.grafo, g.grafo) }))
        .filter((x) => !(x.r.applicable && x.r.value === 1));
      expect(falhas.map((f) => `${f.caso}=${f.r.value}`)).toEqual([]);
    });

    it("Q3c dá 1,00 em todos: as dicas do especialista estão nos passos dele mesmo", () => {
      const falhas = gabaritos
        .map((g) => ({ caso: g.caso, r: q3cDicasNoLugar(g.grafo, g.grafo) }))
        .filter((x) => x.r.applicable && x.r.value !== 1);
      expect(falhas.map((f) => `${f.caso}=${f.r.value}`)).toEqual([]);
    });

    /**
     * O que este teste nomeia: Q3b credita por IGUALDADE DE VALOR, não por
     * posição, porque `alinharPassos` devolve a identidade em 100% das entradas
     * (1097/1097 medidas nas cinco campanhas) e o Map colapsa chave repetida.
     * Num corpus onde a mesma resposta aparece em vários campos da tela, o erro
     * ancorado na terceira ocorrência de "50" é comparado contra a primeira.
     */
    it("Q3b dá 1,00 em todos: os erros do especialista estão nos estados dele mesmo", () => {
      const falhas = gabaritos
        .map((g) => ({ caso: g.caso, r: q3bErrosNoLugar(g.grafo, g.grafo) }))
        .filter((x) => x.r.applicable && x.r.value !== 1);
      expect(falhas.map((f) => `${f.caso}=${f.r.value}`)).toEqual([]);
    });
  });
}

/**
 * O terminador do CTAT não é um estado que o aluno "acerta": é o sentinela do
 * clique no botão Done, e `envelopes.js` já o declara como não-resposta do lado
 * do robô. Contá-lo no denominador de Q3a do outro lado é incoerência do
 * instrumento consigo mesmo, e ela custa 7,7 pontos por caso no 8.12 e 16,9 no
 * 6.17, com casamento medido de 0 em 311 corridas.
 */
describe("o sentinela de conclusão é tratado igual dos dois lados", () => {
  it("o especialista do 8.12 termina no sentinela em todos os casos", () => {
    const gabaritos = gabaritosDe(DOMINIOS[0].dir);
    const terminam = gabaritos.filter((g) => {
      const passos = g.grafo.steps || [];
      return String(passos[passos.length - 1]?.answer ?? "").trim() === "-1";
    });
    expect(terminam.length).toBe(gabaritos.length);
  });

  it("o sentinela não entra no caminho projetado que o Q3a mede", async () => {
    const { projectedPath } = await import("../../functional-equivalence.js");
    const gabaritos = gabaritosDe(DOMINIOS[0].dir);
    for (const g of gabaritos) {
      expect(projectedPath(g.grafo)).not.toContain("-1");
    }
  });
});

/**
 * 2026-08-23: o Envelope A entregava ao robô um valor INTERMEDIÁRIO como se fosse
 * a resposta do problema, em 19 de 19 casos do 8.12. O "animal shelter" recebia
 * "2" (o fator de escala) quando o enunciado pergunta a porcentagem, que é 152% e
 * 88%; o "bands collection" recebia "7/4" e a tarefa fecha em 72.
 *
 * Duas causas somadas em `deriveCorrectAnswer` (parse-ctat-brd.js): a regra da
 * fração vinha antes da regra do valor que fecha a tarefa, e as arestas chegavam
 * na ordem do ARQUIVO em vez da ordem do CAMINHO.
 *
 * Isto não é informação a menos, é informação ERRADA, e a barreira
 * anti-contaminação não pega: ela só verifica se algo do Envelope B vazou para o
 * A, nunca se o que está no A é verdade.
 */
describe("o Envelope A entrega a resposta do problema, não um valor do meio", () => {
  for (const dom of DOMINIOS) {
    it(`${dom.id}: correctAnswer é o valor que fecha a tarefa em todos os casos`, () => {
      const falhas = [];
      for (const g of gabaritosDe(dom.dir)) {
        const reais = (g.grafo.steps || [])
          .map((s) => String(s.answer ?? "").trim())
          .filter((v) => v !== "" && v !== "-1");
        const fecha = reais[reais.length - 1];
        const ca = String(g.envA.correctAnswer ?? "").trim();
        if (ca !== fecha) falhas.push(`${g.caso}: "${ca}" != "${fecha}"`);
      }
      expect(falhas).toEqual([]);
    });
  }
});
