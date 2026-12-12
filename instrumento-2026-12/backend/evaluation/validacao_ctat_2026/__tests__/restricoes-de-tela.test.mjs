/**
 * restricoes-de-tela.test.mjs — a tradução da interface em restrições.
 *
 * O que estes testes travam, e por quê.
 *
 * A mudança de 27/08 passa a entregar ao agente uma descrição ESTRUTURAL da tela
 * (tipo de dado por campo, opções fechadas, faixa quando declarada, agrupamento
 * e ordem em etapas) no lugar de uma lista de identificadores opacos.
 *
 * Isso é poderoso e é perigoso pelo mesmo motivo: informação de tela mal
 * escolhida vira gabarito. A auditoria de 26/08 mediu que um agente-papagaio que
 * só ecoa literais impressos na tela do 8.12 tira 53,7% na métrica primária,
 * batendo todos os agentes reais. Por isso a maior parte dos testes aqui não
 * verifica se a extração funciona: verifica se ela NÃO passa da linha.
 */

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extrairRestricoesDeTela,
  alinharComEnvelope,
  paraPrompt,
  TIPOS,
  FONTES,
  ESTRATEGIAS_DE_ORDEM,
} from "../src/restricoes-de-tela.js";

const BASE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tela = (pasta, arq, pacote) =>
  extrairRestricoesDeTela(path.join(BASE, pasta, "HTML", arq), { pacote });

const T812 = () => tela("dominio_05_fatores_escala_percentuais_8_12", "8.12.html", "8.12");
const T618 = () => tela("dominio_09_fracoes_equivalentes_6_18", "6.18.html", "6.18");
const T712 = () => tela("dominio_08_fatores_conversao_7_12", "7.12.html", "7.12");

// ─────────────────────────────────────────────────────────────────────────────
// A LINHA DE PROVENIÊNCIA
// ─────────────────────────────────────────────────────────────────────────────

describe("a fronteira do que pode ser entregue", () => {
  it("nenhum campo declara faixa que a tela não declarou", () => {
    // O 8.12 não tem min/max em lugar nenhum do HTML. Um campo de porcentagem
    // NÃO pode sair como "0 a 100": o corpus tem 152% e 270%, e inventar faixa
    // seria afirmar sobre a resposta, não sobre a tela.
    for (const c of T812().campos) {
      expect(c.restricoes.minimo).toBeNull();
      expect(c.restricoes.maximo).toBeNull();
    }
  });

  it("faixa só aparece onde o HTML a escreve", () => {
    // O 6.18 declara min/max/step no CTATNumericStepper das divisões da reta.
    const c = T618().campos.find((x) => x.chave === "numline1_denom");
    expect(c.restricoes.minimo).toBe("1");
    expect(c.restricoes.maximo).toBe("20");
    expect(c.evidencia.fonte).toBe(FONTES.ATRIBUTO_CTAT);
  });

  it("todo campo declara de onde a afirmação saiu", () => {
    const validas = new Set(Object.values(FONTES));
    for (const m of [T812(), T618(), T712()]) {
      for (const c of m.campos) {
        expect(validas.has(c.evidencia.fonte)).toBe(true);
        expect(c.evidencia.trecho).toBeTruthy();
      }
    }
  });

  it("o bloco de prompt NÃO entrega a instrução de método impressa na tela", () => {
    // "Using the method of equivalent fractions" está na tela do 8.12 e o aluno a
    // lê, mas não é restrição estrutural: é prescrição de método. A Emenda 4.7 do
    // pré-registro declarou, antes de qualquer medição, que informar o método ao
    // agente é entregar o gabarito. Fica atrás de uma opção explícita.
    const m = T812();
    expect(m.textoFixo.some((t) => /equivalent fractions/i.test(t.texto || ""))).toBe(true);
    expect(paraPrompt(m)).not.toMatch(/equivalent fractions/i);
    expect(paraPrompt(m, { comInstrucaoDaTela: true })).toMatch(/equivalent fractions/i);
  });

  it("o operador impresso DENTRO do combobox não vaza", () => {
    // Achado da auditoria de 27/08: no HTML do 8.12, os dois CTATComboBox da
    // linha Part 1 vêm com o conteúdo preenchido:
    //   <div class="CTATComboBox" data-ctat-labels="--,*,/">*</div>
    // Esse "*" é a AÇÃO CORRETA de dois passos do grafo do especialista, e o "/"
    // no mesmo campo é a misconception pareada dele. Capturar o conteúdo de um
    // widget interativo como texto de tela entregaria os dois de graça.
    const bruto = fs.readFileSync(
      path.join(BASE, "dominio_05_fatores_escala_percentuais_8_12", "HTML", "8.12.html"),
      "utf8"
    );
    expect(bruto).toMatch(/<div class="CTATComboBox" data-ctat-labels="--,\*,\/">\*<\/div>/);

    const m = T812();
    // nem como texto fixo da tela
    expect(m.textoFixo.some((t) => t.texto === "*" || t.texto === "/")).toBe(false);
    // nem em campo nenhum fora da lista de opções, que é legítima
    for (const c of m.campos) {
      const semOpcoes = { ...c, restricoes: { ...c.restricoes, opcoes: null } };
      expect(JSON.stringify(semOpcoes)).not.toMatch(/"\*"/);
    }
    // e no prompt o "*" só pode aparecer como opção do menu
    const bloco = paraPrompt(m);
    for (const linha of bloco.split("\n")) {
      if (/\*/.test(linha)) expect(linha).toMatch(/ESCOLHA FECHADA/);
    }
  });

  it("o bloco de prompt não entrega valor de resposta nenhum", () => {
    // O "100" impresso sob a fração no 8.12 é um valor de célula que coincide
    // com resposta de passo do especialista. Ele é capturado no modelo (para
    // inspeção humana) e NÃO vai para o prompt.
    const m = T812();
    expect(m.textoFixo.some((t) => t.texto === "100")).toBe(true);
    const bloco = paraPrompt(m);
    expect(bloco).not.toMatch(/valor-fixo/);
    expect(bloco.match(/\b100\b/g) || []).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// TIPOS DE DADO
// ─────────────────────────────────────────────────────────────────────────────

describe("restrições de valor por campo", () => {
  it("menu de operação sai como escolha fechada com as opções da tela", () => {
    const c = T712().campos.find((x) => x.chave === "SO1");
    expect(c.restricoes.tipo).toBe(TIPOS.ENUM);
    expect(c.restricoes.opcoes).toEqual(["*", "/"]);
    expect(c.evidencia.fonte).toBe(FONTES.ATRIBUTO_CTAT);
  });

  it("o menu de três opções do 6.18 sai com as três", () => {
    const c = T618().campos.find((x) => x.chave === "equals_combo");
    expect(c.restricoes.opcoes).toEqual(["≟", "=", "≠"]);
  });

  it("botão não carrega valor", () => {
    const c = T812().campos.find((x) => x.chave === "done");
    expect(c.restricoes.tipo).toBe(TIPOS.ACAO);
  });

  it("cabeçalho de coluna dá o tipo, e é evidência mais forte que o nome do id", () => {
    const m = tela("dominio_02_fracoes_decimais_percentuais_ii_6_21", "6.21.html", "6.21");
    const dec = m.campos.find((x) => x.chave === "decimal1");
    expect(dec.restricoes.tipo).toBe(TIPOS.DECIMAL);
    expect(dec.evidencia.fonte).toBe(FONTES.CABECALHO_DE_COLUNA);
  });

  it("elemento de exibição não vira campo preenchível", () => {
    // CTATTextField é o que o aluno LÊ. Tratá-lo como campo faria o agente
    // autorar passos para coisas que ninguém preenche, que é a causa medida da
    // queda do 6.17 quando a tela foi ligada.
    for (const m of [T812(), T618(), T712()]) {
      expect(m.campos.every((c) => c.widget !== "CTATTextField")).toBe(true);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ORDEM DE PREENCHIMENTO
// ─────────────────────────────────────────────────────────────────────────────

describe("ordem de preenchimento", () => {
  it("usa o tabindex quando o autor da tela o escreveu", () => {
    const m = T712();
    expect(m.ordemDePreenchimento.estrategia).toBe(ESTRATEGIAS_DE_ORDEM.TABINDEX);
    expect(m.ordemDePreenchimento.sequencia.slice(0, 3)).toEqual(["OV1", "OV2", "CV1"]);
  });

  it("respeita a dependência que o HTML declara por atributo", () => {
    // data-ctat-ctrl-denominator diz que a reta é controlada pelo campo de
    // divisões: não dá para marcar o ponto antes de dividir a reta.
    const m = T618();
    const reta = m.campos.find((x) => x.chave === "numline1");
    expect(reta.dependeDe.map((d) => d.de)).toContain("numline1_denom");
    const niveis = m.ordemDePreenchimento.niveis;
    const nivelDe = (k) => niveis.findIndex((n) => n.includes(k));
    expect(nivelDe("numline1_denom")).toBeLessThan(nivelDe("numline1"));
  });

  it("o '=' impresso na tela separa entrada de resultado", () => {
    const m = T812();
    const niveis = m.ordemDePreenchimento.niveis;
    const nivelDe = (k) => niveis.findIndex((n) => n.includes(k));
    expect(nivelDe("totalorignumareainput")).toBeLessThan(nivelDe("totalpercentnumareainput"));
    expect(nivelDe("totalpercentnumareainput")).toBeLessThan(nivelDe("totalpercentareainput"));
  });

  it("o botão de concluir é sempre a última etapa", () => {
    for (const m of [T812(), T618(), T712()]) {
      const n = m.ordemDePreenchimento.niveis;
      const done = m.campos.find((c) => c.widget === "CTATDoneButton");
      if (!done) continue;
      expect(n[n.length - 1]).toContain(done.chave);
    }
  });

  it("dentro de uma etapa a ordem é livre, e o bloco diz isso", () => {
    // Forçar fila linear onde a tela não impõe seria inventar restrição, e
    // restrição inventada sobre ordem é ditar o caminho de solução.
    const m = T812();
    expect(m.ordemDePreenchimento.niveis[0].length).toBeGreaterThan(1);
    expect(paraPrompt(m)).toMatch(/Dentro da MESMA etapa a ordem é livre/);
  });

  it("toda etapa vem depois das dependências dos seus campos", () => {
    for (const m of [T812(), T618(), T712()]) {
      const niveis = m.ordemDePreenchimento.niveis;
      const nivelDe = (k) => niveis.findIndex((n) => n.includes(k));
      for (const c of m.campos) {
        for (const d of c.dependeDe) {
          const meu = nivelDe(c.chave);
          const dele = nivelDe(d.de);
          if (dele < 0 || meu < 0) continue;
          expect(dele).toBeLessThan(meu);
        }
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// COBERTURA E ALINHAMENTO
// ─────────────────────────────────────────────────────────────────────────────

describe("cobertura do corpus", () => {
  const pastas = fs
    .readdirSync(BASE, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("dominio_"))
    .map((d) => d.name);

  it("as oito telas com HTML são extraídas sem erro", () => {
    const comHtml = pastas.filter((p) => fs.existsSync(path.join(BASE, p, "HTML")));
    expect(comHtml).toHaveLength(8);
    for (const p of comHtml) {
      const arq = fs.readdirSync(path.join(BASE, p, "HTML")).find((x) => /\.html?$/i.test(x));
      const m = extrairRestricoesDeTela(path.join(BASE, p, "HTML", arq), { pacote: p });
      expect(m.campos.length).toBeGreaterThan(0);
      expect(m.ordemDePreenchimento.niveis.length).toBeGreaterThan(0);
    }
  });

  it("o 6.17 não tem interface no corpus, e isso não pode ser disfarçado", () => {
    // O `_interface/interface.html` dele tem 2 identificadores, nenhum campo, e
    // o enunciado que carrega é de outro problema. Emitir restrição para este
    // pacote seria inventar.
    expect(fs.existsSync(path.join(BASE, "dominio_01_fracoes_reta_6_17", "HTML"))).toBe(false);
  });

  it("telas idênticas produzem modelos idênticos", () => {
    // 6.21, 8.11 e 6.05 compartilham o mesmo HTML byte a byte, exceto o <title>.
    // Na auditoria de 27/08, nove agentes LLM leram essas três telas e devolveram
    // 29, 33 e 21 dependências para o MESMO arquivo. Um extrator determinístico
    // não pode ter essa variação, e é essa a razão de ele não usar modelo.
    const assinatura = (m) =>
      JSON.stringify({
        campos: m.campos.map((c) => [c.chave, c.restricoes.tipo, c.restricoes.formato]),
        deps: m.campos.map((c) => c.dependeDe.map((d) => [d.de, d.fonte])),
        etapas: m.ordemDePreenchimento.niveis,
      });
    const a = assinatura(
      tela("dominio_02_fracoes_decimais_percentuais_ii_6_21", "6.21.html", "6.21")
    );
    const b = assinatura(tela("dominio_03_revisao_percentuais_8_11", "8.11.html", "8.11"));
    const c = assinatura(
      tela("dominio_04_fracoes_decimais_percentuais_i_6_05", "6.05.html", "6.05")
    );
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it("dependência por coluna só vale em linha de tabela de verdade", () => {
    // No 7.15 as quatro linhas rowN_* são pseudo-tabelas em div que ocupam a
    // MESMA célula visual e são exibidas uma de cada vez pelos botões de avançar.
    // Ali a ordem do documento é sequência TEMPORAL, não empilhamento, e a regra
    // de coluna inventava 50 dependências. Restrita a <tr>, sobram 14, todas na
    // tabela externa de verdade.
    const m = tela("dominio_06_raciocinio_proporcional_7_15", "7.15.html", "7.15");
    const porColuna = m.campos
      .flatMap((c) => c.dependeDe)
      .filter((d) => d.fonte === FONTES.CABECALHO_DE_COLUNA);
    expect(porColuna.length).toBeLessThan(20);
    for (const c of m.campos) {
      if (c.dependeDe.some((d) => d.fonte === FONTES.CABECALHO_DE_COLUNA)) {
        expect(c.linhaDeTabelaReal).toBe(true);
      }
    }
  });

  it("id repetido no documento não faz dois widgets colidirem", () => {
    // O HTML do 7.15 declara id="row1_1" duas vezes.
    const m = tela("dominio_06_raciocinio_proporcional_7_15", "7.15.html", "7.15");
    const chaves = m.campos.map((c) => c.chave);
    expect(new Set(chaves).size).toBe(chaves.length);
  });

  it("o alinhamento com o Envelope A casa os menus sem id do 8.12", () => {
    const m = alinharComEnvelope(T812(), [
      "totalorignumareainput",
      "totalorigdenomareainput",
      "totaloperatornumpulldownmenu",
      "totaloperatordenompulldownmenu",
      "done",
    ]);
    const chaves = m.campos.map((c) => c.chave);
    expect(chaves).toContain("totaloperatornumpulldownmenu");
    expect(chaves).toContain("totaloperatordenompulldownmenu");
    expect(m.alinhamento.casados).toBe(5);
  });

  it("o alinhamento não inventa campo: o que não casa é reportado", () => {
    const m = alinharComEnvelope(T712(), ["OV1", "campo_que_nao_existe"]);
    expect(m.alinhamento.naoCasados.doEnvelope).toContain("campo_que_nao_existe");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// O BLOCO QUE VAI PARA O PROMPT
// ─────────────────────────────────────────────────────────────────────────────

describe("o bloco de prompt", () => {
  it("traz tipo, opções e etapas", () => {
    const b = paraPrompt(T812());
    expect(b).toMatch(/ESCOLHA FECHADA: \* \| \//);
    expect(b).toMatch(/ORDEM DE PREENCHIMENTO/);
    expect(b).toMatch(/ETAPA 1:/);
    expect(b).toMatch(/REGRA FORTE DA SEQUÊNCIA/);
  });

  it("diz explicitamente o que a tela NÃO decide", () => {
    // Sem esta frase o agente pode ler as etapas como o método de resolução.
    expect(paraPrompt(T812())).toMatch(/O que a tela NÃO diz, e você decide/);
  });

  it("some quando não há campo, em vez de emitir bloco vazio", () => {
    expect(paraPrompt({ campos: [] })).toBe("");
  });
});
