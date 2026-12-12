#!/usr/bin/env node
/**
 * resumir-campanha.mjs — as tabelas do artigo, a partir dos arquivos de uma campanha.
 *
 * Em 24/08/2026 a tabela dos 16 grupos e a tabela do efeito da tela foram montadas
 * à mão, e duas coisas escaparam: o resumo do efeito da tela saiu com cinco
 * pacotes em vez de seis, e os agregados de dois grupos tiveram de ser copiados
 * antes de o arquivo bruto ser sobrescrito. Aqui as duas tabelas saem do que está
 * gravado, sempre do mesmo jeito, com a medida nova da Emenda 6 (`q3aOrdem`) ao
 * lado do Q3a.
 *
 * Lê os `.json` de uma pasta (a que `rodar-campanha.mjs` preenche), ignora o que
 * não é arquivo de campanha, e escreve:
 *   - a tabela completa, uma linha por grupo;
 *   - o efeito do bloco de interface, pareado por pacote (tela menos controle, no
 *     mesmo modelo), com a média de todos os pacotes E a média sem o 6.18, lado a
 *     lado, como a Emenda 6 (E6.5) pede.
 *
 * Quando a pasta tem mais de um modelo com a tela (plano dos modelos equivalentes,
 * Emenda 7), sai também a comparação entre modelos: o resumo de cada modelo e a
 * diferença de cada PAR fixado na emenda, problema a problema, só nos problemas
 * que os dois mediram.
 *
 * Uso:
 *   node src/resumir-campanha.mjs <pasta>                  # mostra na tela
 *   node src/resumir-campanha.mjs <pasta> --md RESULTADOS.md --json resultados.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootstrapCI } from "../../stats.js";

const METRICAS = [
  "q1",
  "q2",
  "q2Uniao",
  "q3a",
  "q3aOrdem",
  "q3b",
  "q3c",
  "q4",
  "q4Especialista",
  "q5",
];
const ROTULO = {
  q1: "Q1",
  q2: "Q2",
  q2Uniao: "Q2 união",
  q3a: "Q3a",
  q3aOrdem: "Q3a ordem aceita",
  q3b: "Q3b",
  q3c: "Q3c",
  q4: "Q4",
  q4Especialista: "Q4 esp.",
  q5: "Q5",
};
const PAREADAS = ["q2", "q3a", "q3aOrdem", "q3b", "q4"];

/**
 * Os pares da Emenda 7, fixados antes de qualquer execução. Cada par é
 * [modelo A, modelo B, o que o par contrasta]; a diferença reportada é A menos B.
 */
export const PARES = Object.freeze([
  ["claude-haiku-5.5", "gpt-6-luna", "mesmo preço, fechados, laboratórios diferentes"],
  ["qwen4-35b", "gemma-4-26b", "abertos pequenos, oriental e ocidental"],
  ["qwen4-35b", "gpt-6-luna", "aberto oriental e fechado ocidental, índice próximo"],
  ["claude-opus-5.5", "gemini-4-neon", "topo, laboratórios diferentes (sondagem)"],
  ["claude-opus-5.5", "claude-sonnet-5.5", "mesmo laboratório, topo e degrau do meio (sondagem)"],
  [
    "claude-sonnet-5.5",
    "claude-haiku-5.5",
    "mesmo laboratório, degrau do meio e pequeno (sondagem)",
  ],
  ["claude-opus-5.5", "claude-haiku-5.5", "mesmo laboratório, topo e pequeno (sondagem)"],
  ["gemini-4-neon", "gemma-4-26b", "mesmo laboratório, topo e aberto pequeno (sondagem)"],
]);

const pp = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 10 : null);
const pacote = (dominio) => String(dominio).replace("_", ".");

/** O grupo de um arquivo de campanha, pelo que o executor gravou nas opções. */
function grupoDe(manifesto) {
  const o = manifesto?.opts || {};
  if (o.comRestricoes) return "restricoes";
  const base = o.semTela ? "controle" : "tela";
  return base + (o.semOrcamento ? "-sem-orcamento" : "") + (o.comOrcamento ? "-com-orcamento" : "");
}

/** Uma linha da tabela, a partir do conteúdo de um arquivo de campanha. */
export function linhaDoGrupo(dados, arquivo = null) {
  const m = dados.manifesto || {};
  const a = dados.agregado || {};
  const linha = {
    arquivo,
    pacote: pacote(m.dominio),
    grupo: grupoDe(m),
    modelo: m.modeloPretendido?.model || a.modelo?.model || null,
    completa: dados.escopo === "completa",
    n: a.n || null,
    replicas: m.replicas ?? null,
    referencia: m.referencia || "anterior à Emenda 6",
    commit: m.codigo?.commit || null,
    codigoSujo: m.codigo?.sujo ?? null,
    custoEstimadoUSD: m.uso?.custoEstimadoUSD ?? null,
    truncamentos: (dados.resultados || [])
      .flatMap((r) => r.runs || [])
      .reduce((s, x) => s + (x.proveniencia?.tracesRecuperadosDeTruncamento || 0), 0),
    juiz: a.juiz?.validadeDoJuizCorpus
      ? {
          rejeitaDistratores: pp(a.juiz.validadeDoJuizCorpus.rejeicaoDistratoresComGuarda?.p),
          aprovaErrosDoEspecialista: pp(
            a.juiz.validadeDoJuizCorpus.aprovacaoErrosDoEspecialista?.p
          ),
        }
      : null,
  };
  for (const k of METRICAS) {
    const ic = a.metricas?.[k]?.ic;
    linha[k] = ic
      ? {
          m: pp(ic.mean),
          li: pp(ic.lowerUnilateral95),
          k: a.metricas[k].aplicavel,
          ok: !!ic.confiavel,
        }
      : null;
  }
  return linha;
}

/** Lê uma pasta e devolve as linhas, na ordem pacote, modelo, grupo. */
export function lerPasta(pasta) {
  const linhas = [];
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
    // só arquivo de campanha: tem manifesto com domínio e um agregado
    if (!dados?.manifesto?.dominio || !dados?.agregado) continue;
    linhas.push(linhaDoGrupo(dados, f));
  }
  return linhas.sort(
    (x, y) =>
      x.pacote.localeCompare(y.pacote) ||
      String(x.modelo).localeCompare(String(y.modelo)) ||
      x.grupo.localeCompare(y.grupo)
  );
}

/**
 * Efeito do bloco de interface: tela menos controle, no mesmo pacote e modelo.
 * A média vem com todos os pacotes pareados e também sem o 6.18.
 */
export function efeitoDaTela(linhas) {
  const pares = [];
  for (const t of linhas.filter((l) => l.grupo === "tela")) {
    const c = linhas.find(
      (l) => l.grupo === "controle" && l.pacote === t.pacote && l.modelo === t.modelo
    );
    if (!c) continue;
    const par = { pacote: t.pacote, modelo: t.modelo };
    for (const k of PAREADAS) {
      par[k] =
        Number.isFinite(t[k]?.m) && Number.isFinite(c[k]?.m)
          ? Math.round((t[k].m - c[k].m) * 10) / 10
          : null;
    }
    pares.push(par);
  }
  const media = (lista) => {
    const out = { pacotes: lista.length };
    for (const k of PAREADAS) {
      const v = lista.map((p) => p[k]).filter(Number.isFinite);
      out[k] = v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null;
    }
    return out;
  };
  return {
    pares,
    media: media(pares),
    mediaSem618: media(pares.filter((p) => p.pacote !== "6.18")),
  };
}

/**
 * Lê os arquivos de campanha de uma pasta COM os resultados por problema, só dos
 * grupos com a tela (o grupo que os modelos têm em comum).
 */
export function lerPorProblema(pasta) {
  const arquivos = [];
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
    if (!m?.dominio || !dados.agregado || grupoDe(m) !== "tela") continue;
    arquivos.push({
      arquivo: f,
      pacote: pacote(m.dominio),
      modelo: m.modeloPretendido?.id || m.modeloPretendido?.model || null,
      replicas: m.replicas ?? null,
      amostra: m.amostra?.casos || null,
      problemas: (dados.resultados || [])
        .filter((r) => r.estado === "ok")
        .map((r) => ({ chave: `${pacote(m.dominio)}/${r.caso}`, metrics: r.metrics || {} })),
    });
  }
  return arquivos;
}

/** O valor de uma métrica num problema, ou null se ela não se aplica ali. */
const valor = (problema, k) => {
  const x = problema.metrics?.[k];
  return x && x.applicable !== false && Number.isFinite(x.value) ? x.value : null;
};

/**
 * Comparação entre modelos (Emenda 7).
 *
 * `modelos`: para cada modelo, a média de cada métrica entre todos os problemas
 * que ele mediu (cada problema pesa igual, de qualquer pacote).
 *
 * `pares`: para cada par fixado na emenda, a diferença A menos B calculada SÓ nos
 * problemas que os dois mediram, com intervalo de 95% por reamostragem dos
 * problemas (semente fixa). Par sem problema em comum sai com n = 0, não some:
 * a ausência tem de aparecer na tabela.
 */
export function compararModelos(arquivos, opts = {}) {
  const { seed = 42, iterations = 10000, pares = PARES } = opts;
  const porModelo = new Map();
  for (const a of arquivos) {
    const m = porModelo.get(a.modelo) || {
      modelo: a.modelo,
      pacotes: new Set(),
      problemas: new Map(),
    };
    m.pacotes.add(a.pacote);
    m.replicas = a.replicas;
    m.porAmostra = m.porAmostra || !!a.amostra;
    for (const p of a.problemas) m.problemas.set(p.chave, p);
    porModelo.set(a.modelo, m);
  }

  const modelos = [...porModelo.values()].map((m) => {
    const linha = {
      modelo: m.modelo,
      pacotes: m.pacotes.size,
      problemas: m.problemas.size,
      replicas: m.replicas,
      porAmostra: m.porAmostra,
    };
    for (const k of PAREADAS) {
      const v = [...m.problemas.values()].map((p) => valor(p, k)).filter((x) => x !== null);
      linha[k] = v.length ? { m: pp(v.reduce((s, x) => s + x, 0) / v.length), n: v.length } : null;
    }
    return linha;
  });

  const comparacoes = [];
  for (const [a, b, contraste] of pares) {
    const A = porModelo.get(a);
    const B = porModelo.get(b);
    if (!A && !B) continue; // nenhum dos dois na pasta: o par não é desta campanha
    const comuns = A && B ? [...A.problemas.keys()].filter((c) => B.problemas.has(c)) : [];
    const par = { a, b, contraste, problemasEmComum: comuns.length };
    for (const k of PAREADAS) {
      const linhas = [];
      for (const c of comuns) {
        const va = valor(A.problemas.get(c), k);
        const vb = valor(B.problemas.get(c), k);
        if (va !== null && vb !== null) linhas.push({ value: va - vb, cluster: c });
      }
      if (!linhas.length) {
        par[k] = null;
        continue;
      }
      const ic = bootstrapCI(linhas, { iterations, seed });
      par[k] = { dif: pp(ic.mean), li: pp(ic.lower), ls: pp(ic.upper), n: linhas.length };
    }
    comparacoes.push(par);
  }
  return { modelos, pares: comparacoes };
}

const cel = (x) => (x === null || x === undefined ? "—" : String(x).replace(".", ","));
const sinal = (x) =>
  Number.isFinite(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${cel(Math.abs(x))}` : "—";

/** A comparação entre modelos, em Markdown. */
export function comparacaoEmMarkdown(comparacao) {
  const out = [];
  out.push("## Comparação entre modelos");
  out.push("");
  out.push(
    "Média entre os problemas que cada modelo mediu, em porcentagem. Cada problema pesa igual. " +
      "Modelo marcado com amostra rodou só nos problemas sorteados, com uma réplica."
  );
  out.push("");
  out.push(
    `| modelo | pacotes | problemas | réplicas | ${PAREADAS.map((k) => ROTULO[k]).join(" | ")} |`
  );
  out.push(`| --- | --- | --- | --- | ${PAREADAS.map(() => "---").join(" | ")} |`);
  for (const m of comparacao.modelos) {
    out.push(
      `| ${m.modelo}${m.porAmostra ? " (amostra)" : ""} | ${m.pacotes} | ${m.problemas} | ${cel(m.replicas)} | ` +
        `${PAREADAS.map((k) => cel(m[k]?.m)).join(" | ")} |`
    );
  }
  out.push("");
  out.push("### Pares fixados na Emenda 7");
  out.push("");
  out.push(
    "Diferença em pontos percentuais, primeiro modelo menos o segundo, só nos problemas que os dois mediram. " +
      "Entre colchetes, o intervalo de 95% por reamostragem dos problemas. " +
      "Intervalo que cruza o zero não separa os dois modelos."
  );
  out.push("");
  out.push(`| par | o que contrasta | problemas | ${PAREADAS.map((k) => ROTULO[k]).join(" | ")} |`);
  out.push(`| --- | --- | --- | ${PAREADAS.map(() => "---").join(" | ")} |`);
  for (const p of comparacao.pares) {
    const celula = (x) => (x ? `${sinal(x.dif)} [${sinal(x.li)}; ${sinal(x.ls)}]` : "—");
    out.push(
      `| ${p.a} − ${p.b} | ${p.contraste} | ${p.problemasEmComum} | ${PAREADAS.map((k) => celula(p[k])).join(" | ")} |`
    );
  }
  out.push("");
  return out.join("\n");
}

/** As duas tabelas, em Markdown. */
export function emMarkdown(linhas, efeito) {
  const out = [];
  out.push("## Tabela completa");
  out.push("");
  out.push(
    "Média entre problemas aplicáveis das medianas das réplicas, em porcentagem. " +
      "`Q3a` cobra a ordem em que o especialista demonstrou; `Q3a ordem aceita` é a mesma pergunta, " +
      "por passo e na ordem que o tutor do especialista aceita (Emenda 6)."
  );
  out.push("");
  out.push(
    `| pacote | grupo | modelo | n | ${METRICAS.map((k) => ROTULO[k]).join(" | ")} | truncamentos | custo est. (US$) |`
  );
  out.push(`| --- | --- | --- | --- | ${METRICAS.map(() => "---").join(" | ")} | --- | --- |`);
  for (const l of linhas) {
    const n = l.n
      ? `${l.n.medidos}/${l.n.total}` +
        (l.n.inaptos ? ` (${l.n.inaptos} inaptos)` : "") +
        (l.n.falhas ? ` (${l.n.falhas} falhas)` : "")
      : "—";
    out.push(
      `| ${l.pacote} | ${l.grupo}${l.completa ? "" : " (parcial)"} | ${l.modelo || "—"} | ${n} | ` +
        METRICAS.map((k) => cel(l[k]?.m)).join(" | ") +
        ` | ${l.truncamentos} | ${cel(l.custoEstimadoUSD)} |`
    );
  }
  const versoes = [...new Set(linhas.map((l) => l.commit).filter(Boolean))];
  const referencias = [...new Set(linhas.map((l) => l.referencia))];
  out.push("");
  out.push(
    `Referência do especialista: ${referencias.join(", ")}. ` +
      `Código: ${versoes.length ? versoes.map((c) => "`" + c.slice(0, 8) + "`").join(", ") : "sem registro"}` +
      (linhas.some((l) => l.codigoSujo) ? " (algum grupo rodou com mudança não gravada)." : ".")
  );

  if (!efeito.pares.length) {
    out.push("");
    return out.join("\n");
  }

  out.push("");
  out.push("## Efeito do bloco de interface, pareado por pacote");
  out.push("");
  out.push("Diferença em pontos percentuais, tela menos controle, no mesmo modelo.");
  out.push("");
  out.push(`| pacote | ${PAREADAS.map((k) => ROTULO[k]).join(" | ")} |`);
  out.push(`| --- | ${PAREADAS.map(() => "---").join(" | ")} |`);
  for (const p of efeito.pares) {
    out.push(`| ${p.pacote} | ${PAREADAS.map((k) => sinal(p[k])).join(" | ")} |`);
  }
  out.push(
    `| **média, ${efeito.media.pacotes} pacotes** | ${PAREADAS.map((k) => sinal(efeito.media[k])).join(" | ")} |`
  );
  if (efeito.mediaSem618.pacotes !== efeito.media.pacotes) {
    out.push(
      `| **média sem o 6.18, ${efeito.mediaSem618.pacotes} pacotes** | ${PAREADAS.map((k) => sinal(efeito.mediaSem618[k])).join(" | ")} |`
    );
  }
  out.push("");
  return out.join("\n");
}

function main() {
  const args = process.argv.slice(2);
  const tira = (nome) => {
    const i = args.indexOf(nome);
    return i >= 0 ? args.splice(i, 2)[1] : null;
  };
  const md = tira("--md");
  const json = tira("--json");
  const pasta = args[0];
  if (!pasta || !fs.existsSync(pasta)) {
    console.error(
      "uso: node src/resumir-campanha.mjs <pasta da campanha> [--md arquivo] [--json arquivo]"
    );
    process.exit(1);
  }
  const linhas = lerPasta(pasta);
  if (!linhas.length) {
    console.error(`nenhum arquivo de campanha em ${pasta}`);
    process.exit(1);
  }
  const efeito = efeitoDaTela(linhas);
  let texto = emMarkdown(linhas, efeito);
  // Mais de um modelo com a tela: é campanha de comparação entre modelos.
  const porProblema = lerPorProblema(pasta);
  const comparacao =
    new Set(porProblema.map((a) => a.modelo)).size > 1 ? compararModelos(porProblema) : null;
  if (comparacao) texto += "\n" + comparacaoEmMarkdown(comparacao);
  console.log(texto);
  if (md) fs.writeFileSync(md, texto);
  if (json) {
    fs.writeFileSync(
      json,
      JSON.stringify(
        { grupos: linhas, efeitoDaTela: efeito, comparacaoEntreModelos: comparacao },
        null,
        2
      )
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
