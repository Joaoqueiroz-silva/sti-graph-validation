#!/usr/bin/env node
/**
 * src/q4-enderecamento.mjs — leitura de sensibilidade do Q4 (Emenda 8, E8.6).
 *
 * O Q4 aprova uma mensagem de erro quando ela tem substância (C1), fala COM o
 * aluno (C3) e não entrega a resposta (C4). O C3 reconhece a segunda pessoa por
 * pronome ou por uma lista fechada de 13 imperativos (`segundaPessoa`, em
 * metrics.js). Na rodada de 12/12/2026 o Sonnet 5.5 tirou 46% no Q4, e a leitura
 * das mensagens reprovadas mostrou o motivo: a maioria fala com o aluno com
 * palavras que a lista não tem ("Boa tentativa! Veja quanto vale cada espaço",
 * "Pense em multiplicar", "Releia a pergunta").
 *
 * Este módulo NÃO muda o Q4 registrado. Ele relê as mensagens que já estão
 * guardadas nos arquivos de grupo com duas versões mais largas do C3, aplicadas
 * do mesmo jeito a todos os modelos e ao especialista:
 *
 *   S1  C3 do instrumento OU um imperativo de uma lista maior;
 *   S2  S1 OU uma abertura dirigida ao aluno ("Boa tentativa!", "Quase!",
 *       "Cuidado") OU uma pergunta direta.
 *
 * As duas listas foram escritas DEPOIS de ver o Q4 da rodada. É leitura de
 * sensibilidade declarada como post hoc, não uma métrica nova.
 *
 *   node src/q4-enderecamento.mjs <pasta> [--md arquivo] [--json arquivo]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootstrapCI } from "./stats.js";
import { PARES } from "./resumir-campanha.mjs";

const semAcento = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * Imperativos que a lista do instrumento não tem. Ficaram de fora, de propósito,
 * as formas que também são substantivo ou palavra de outra língua ("some",
 * "teste", "escolha", "analise", "divida"): contá-las aprovaria texto que não fala
 * com ninguém. Infinitivo ("Reler a pergunta") não é endereçamento e não entra.
 */
export const IMPERATIVOS_AMPLIADOS = Object.freeze([
  // português
  "veja",
  "pense",
  "releia",
  "leia",
  "procure",
  "repare",
  "perceba",
  "descubra",
  "imagine",
  "experimente",
  "calcule",
  "multiplique",
  "subtraia",
  "simplifique",
  "converta",
  "estime",
  "volte",
  "faca",
  "refaca",
  "marque",
  "troque",
  "inverta",
  "mantenha",
  "aplique",
  "comece",
  "confirme",
  "siga",
  "reflita",
  "identifique",
  "localize",
  "coloque",
  "escreva",
  "revise",
  "reaproveite",
  "pergunte",
  "preste",
  // inglês (as mensagens do especialista)
  "think",
  "see",
  "reread",
  "notice",
  "recall",
  "enter",
  "type",
  "click",
  "select",
  "choose",
  "drag",
]);

const RE_IMPERATIVO = new RegExp(`\\b(${IMPERATIVOS_AMPLIADOS.join("|")})\\b`);
const RE_ABERTURA =
  /^(boa|bom|quase|otimo|otima|excelente|legal|muito bem|certo|isso|parabens|cuidado|atencao|calma|perto|opa|ops|good|nice|great|almost|close|careful|oops|well done|not quite)\b/;

export const imperativoAmpliado = (texto) => RE_IMPERATIVO.test(semAcento(texto));
export const aberturaOuPergunta = (texto) => {
  const t = semAcento(texto).trim();
  return RE_ABERTURA.test(t) || t.includes("?");
};

/** As três leituras de um item do Q4 como ele está guardado (c1, c3, c4 e o texto). */
export function leiturasDoItem(item) {
  const s1 = !!item.c3 || imperativoAmpliado(item.texto);
  const s2 = s1 || aberturaOuPergunta(item.texto);
  return {
    registrado: !!(item.c1 && item.c3 && item.c4),
    s1: !!(item.c1 && s1 && item.c4),
    s2: !!(item.c1 && s2 && item.c4),
  };
}

const LEITURAS = ["registrado", "s1", "s2"];

/** A taxa de cada leitura num conjunto de itens (as mensagens de um grafo). */
export function taxasDoGrafo(itens = []) {
  if (!itens.length) return null;
  const conta = { registrado: 0, s1: 0, s2: 0 };
  for (const it of itens) {
    const l = leiturasDoItem(it);
    for (const k of LEITURAS) if (l[k]) conta[k]++;
  }
  return Object.fromEntries(LEITURAS.map((k) => [k, conta[k] / itens.length]));
}

/** Mediana "de baixo", a mesma que a rodada usa para resumir as réplicas. */
const mediana = (xs) => {
  const o = xs.slice().sort((a, b) => a - b);
  return o[Math.floor((o.length - 1) / 2)];
};

const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);

/** Relê o Q4 de todos os arquivos de grupo de uma pasta. */
export function relerQ4(pasta, opts = {}) {
  const { iterations = 10000, seed = 42 } = opts;
  const porModelo = new Map();
  let conferidas = 0;
  let divergentes = 0;
  for (const f of fs
    .readdirSync(pasta)
    .filter((x) => x.endsWith(".json"))
    .sort()) {
    let dados;
    try {
      dados = JSON.parse(fs.readFileSync(path.join(pasta, f), "utf8"));
    } catch {
      continue;
    }
    const m = dados?.manifesto;
    if (!m?.dominio || !dados.agregado) continue;
    const modelo = m.modeloPretendido?.id || m.modeloPretendido?.model;
    const reg = porModelo.get(modelo) || { modelo, problemas: new Map(), mensagens: 0, curtas: 0 };
    porModelo.set(modelo, reg);
    for (const p of dados.resultados || []) {
      if (p.estado !== "ok") continue;
      const porReplica = [];
      for (const run of p.runs || []) {
        if (run.estado !== "ok" || run.contaminadoPorFallback) continue;
        const q4 = run.metrics?.q4;
        if (!q4 || q4.applicable === false || !Array.isArray(q4.itens) || !q4.itens.length)
          continue;
        const t = taxasDoGrafo(q4.itens);
        // A leitura "registrado" tem de reproduzir o valor que a rodada gravou.
        conferidas++;
        if (Math.abs(t.registrado - q4.value) > 0.0006) divergentes++;
        porReplica.push(t);
        reg.mensagens += q4.itens.length;
        reg.curtas += q4.itens.filter((i) => !i.c1).length;
      }
      if (!porReplica.length) continue;
      const linha = Object.fromEntries(
        LEITURAS.map((k) => [k, mediana(porReplica.map((t) => t[k]))])
      );
      const esp = taxasDoGrafo(p.metrics?.q4Especialista?.itens || []);
      reg.problemas.set(`${m.dominio}/${p.caso}`, { ...linha, especialista: esp });
    }
  }

  const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
  const modelos = [...porModelo.values()]
    .sort((a, b) => String(a.modelo).localeCompare(String(b.modelo)))
    .map((reg) => {
      const ps = [...reg.problemas.values()];
      const esp = ps.map((p) => p.especialista).filter(Boolean);
      return {
        modelo: reg.modelo,
        problemas: ps.length,
        mensagens: reg.mensagens,
        semSubstancia: r3(reg.curtas / (reg.mensagens || NaN)),
        ...Object.fromEntries(LEITURAS.map((k) => [k, r3(media(ps.map((p) => p[k])))])),
        especialista: Object.fromEntries(LEITURAS.map((k) => [k, r3(media(esp.map((e) => e[k])))])),
      };
    });

  const pares = [];
  for (const [a, b, contraste] of PARES) {
    const A = porModelo.get(a);
    const B = porModelo.get(b);
    if (!A || !B) continue;
    const comuns = [...A.problemas.keys()].filter((k) => B.problemas.has(k));
    const par = { a, b, contraste, problemasEmComum: comuns.length };
    for (const k of LEITURAS) {
      const linhas = comuns.map((c) => ({
        value: A.problemas.get(c)[k] - B.problemas.get(c)[k],
        cluster: c,
      }));
      const ic = linhas.length ? bootstrapCI(linhas, { iterations, seed }) : null;
      par[k] = ic ? { dif: r3(ic.mean), li: r3(ic.lower), ls: r3(ic.upper) } : null;
    }
    pares.push(par);
  }
  return { modelos, pares, replicasConferidas: conferidas, replicasDivergentes: divergentes };
}

const pc = (x) => (Number.isFinite(x) ? String(Math.round(x * 1000) / 10).replace(".", ",") : "—");
const pp = (x) =>
  Number.isFinite(x)
    ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${String(Math.abs(Math.round(x * 1000) / 10)).replace(".", ",")}`
    : "—";

export function q4EmMarkdown(r) {
  const out = [
    "## Q4: leitura de sensibilidade do critério de endereçamento",
    "",
    'O Q4 registrado não muda. As colunas S1 e S2 releem as mesmas mensagens com um critério mais largo para "fala com o aluno": S1 acrescenta imperativos que a lista do instrumento não tem; S2 acrescenta também a abertura dirigida ao aluno e a pergunta direta. Leitura post hoc, definida depois de ver o Q4 da rodada.',
    "",
    "| modelo | problemas | mensagens | sem substância (%) | Q4 registrado (%) | Q4 em S1 (%) | Q4 em S2 (%) | especialista: registrado / S1 / S2 (%) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const m of r.modelos) {
    out.push(
      `| ${m.modelo} | ${m.problemas} | ${m.mensagens} | ${pc(m.semSubstancia)} | ${pc(m.registrado)} | ${pc(m.s1)} | ${pc(m.s2)} | ${pc(m.especialista.registrado)} / ${pc(m.especialista.s1)} / ${pc(m.especialista.s2)} |`
    );
  }
  out.push(
    "",
    `"Sem substância" é a parte das mensagens com menos de 20 caracteres (critério C1), que nenhuma leitura aprova. A leitura "registrado" foi conferida contra o valor gravado em ${r.replicasConferidas} réplicas, com ${r.replicasDivergentes} divergências.`,
    "",
    "| par | problemas | registrado (p.p.) | S1 (p.p.) | S2 (p.p.) |",
    "| --- | --- | --- | --- | --- |"
  );
  const cel = (x) => (x ? `${pp(x.dif)} [${pp(x.li)}; ${pp(x.ls)}]` : "—");
  for (const p of r.pares) {
    if (!p.problemasEmComum) continue;
    out.push(
      `| ${p.a} − ${p.b} | ${p.problemasEmComum} | ${cel(p.registrado)} | ${cel(p.s1)} | ${cel(p.s2)} |`
    );
  }
  return out.join("\n");
}

function main() {
  const args = process.argv.slice(2);
  const tira = (nome) => {
    const i = args.indexOf(nome);
    if (i < 0) return null;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const md = tira("--md");
  const json = tira("--json");
  if (!args[0]) {
    console.error(
      "uso: node src/q4-enderecamento.mjs <pasta da campanha> [--md arquivo] [--json arquivo]"
    );
    process.exit(2);
  }
  const r = relerQ4(path.resolve(args[0]));
  const texto = q4EmMarkdown(r);
  if (md) fs.writeFileSync(md, texto + "\n");
  if (json) fs.writeFileSync(json, JSON.stringify(r, null, 2) + "\n");
  console.log(texto);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
