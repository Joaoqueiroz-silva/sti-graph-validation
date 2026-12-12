#!/usr/bin/env node
/**
 * src/resumir-juiz.mjs — as tabelas do Q5 julgado depois da geração (Emenda 8).
 *
 * Lê os arquivos de grupo da campanha e os vereditos em `<pasta>/juiz/<id>/` e
 * monta: o Q5 de cada modelo, a validade do juiz nos controles, os pares fixados
 * e, se houver um segundo juiz, a concordância entre os dois na sondagem e a
 * checagem de favorecimento de família.
 *
 *   node src/resumir-juiz.mjs <pasta> [--principal opus-5.5] \
 *        [--segundo glm-4.5-raciocinando] [--md Q5.md] [--json q5.json]
 *
 * Não chama modelo nenhum.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  JUIZES,
  LIMIAR_DO_JUIZ,
  lerGrupos,
  montarTrabalho,
  lerLinhas,
  q5PorModelo,
  validadeDoJuizNaCampanha,
  diferencaDeQ5,
  concordanciaEntreJuizes,
  referenciaEmArquivo,
  referenciaDeArquivo,
} from "./juiz-posterior.mjs";
import { PARES } from "./resumir-campanha.mjs";

const pastaDoJuiz = (pasta, id) => path.join(pasta, "juiz", id);

/** Os motivos das falhas de um juiz, contados. */
function motivosDeFalha(pasta, id, comVeredito) {
  const falhas = lerLinhas(path.join(pastaDoJuiz(pasta, id), "falhas.jsonl"));
  const conta = {};
  for (const [chave, f] of falhas) {
    if (comVeredito.has(chave)) continue; // falhou antes e foi julgado depois
    const m = String(f.motivo || "sem motivo")
      .replace(/\(.*$/, "")
      .trim();
    conta[m] = (conta[m] || 0) + 1;
  }
  return conta;
}

function lerManifestoDoJuiz(pasta, id) {
  const arq = path.join(pastaDoJuiz(pasta, id), "MANIFESTO.json");
  if (!fs.existsSync(arq)) return null;
  const m = JSON.parse(fs.readFileSync(arq, "utf8"));
  const custo = (m.execucoes || []).reduce(
    (s, e) => s + (e.custoRealUSD ?? e.custoEstimadoUSD ?? 0),
    0
  );
  return {
    execucoes: (m.execucoes || []).length,
    custoUSD: Math.round(custo * 10000) / 10000,
    custoCobrado: (m.execucoes || []).every((e) => e.custoRealUSD !== undefined),
    codigo: [
      ...new Set((m.execucoes || []).map((e) => e.codigo?.commit?.slice(0, 8)).filter(Boolean)),
    ],
    vereditosSha256: m.vereditosSha256 || null,
  };
}

/** Tudo o que as tabelas mostram, em um objeto. */
export function resumirJuiz(pasta, opts = {}) {
  const { principal = "opus-5.5", segundo = null, referencia, iterations, seed } = opts;
  const grupos = lerGrupos(pasta);
  const trabalho = montarTrabalho(grupos, referencia ? { referencia } : {});
  const vP = lerLinhas(path.join(pastaDoJuiz(pasta, principal), "vereditos.jsonl"));
  const boot = { ...(iterations ? { iterations } : {}), ...(seed ? { seed } : {}) };

  const q5 = q5PorModelo(trabalho, vP);
  const porModelo = new Map(q5.map((l) => [l.modelo, l]));
  const pares = [];
  for (const [a, b, contraste] of PARES) {
    if (!porModelo.has(a) || !porModelo.has(b)) continue;
    pares.push({ a, b, contraste, ...diferencaDeQ5(porModelo.get(a), porModelo.get(b), boot) });
  }

  // O nome da pasta fica de fora de propósito: o mesmo conjunto de arquivos tem
  // de dar a mesma tabela, byte a byte, em qualquer lugar em que for conferido.
  const resumo = {
    principal: {
      juiz: JUIZES[principal] || { id: principal },
      pedidos: trabalho.pedidos.length,
      comVeredito: trabalho.pedidos.filter((p) => vP.has(p.chave)).length,
      falhas: motivosDeFalha(pasta, principal, vP),
      manifesto: lerManifestoDoJuiz(pasta, principal),
      validade: validadeDoJuizNaCampanha(trabalho, vP),
      q5: q5.map(({ porProblema: _p, ...l }) => l),
      pares,
    },
    limiar: LIMIAR_DO_JUIZ,
  };

  if (segundo) {
    const amostra = montarTrabalho(grupos, {
      soAmostra: true,
      ...(referencia ? { referencia } : {}),
    });
    const vS = lerLinhas(path.join(pastaDoJuiz(pasta, segundo), "vereditos.jsonl"));
    resumo.segundo = {
      juiz: JUIZES[segundo] || { id: segundo },
      problemas: amostra.problemas.size,
      pedidos: amostra.pedidos.length,
      comVeredito: amostra.pedidos.filter((p) => vS.has(p.chave)).length,
      falhas: motivosDeFalha(pasta, segundo, vS),
      manifesto: lerManifestoDoJuiz(pasta, segundo),
      validade: validadeDoJuizNaCampanha(amostra, vS),
      q5: q5PorModelo(amostra, vS).map(({ porProblema: _p, ...l }) => l),
      // o juiz principal nos MESMOS problemas, para os dois ficarem lado a lado
      q5DoPrincipalNaAmostra: q5PorModelo(amostra, vP).map(({ porProblema: _p, ...l }) => l),
      validadeDoPrincipalNaAmostra: validadeDoJuizNaCampanha(amostra, vP),
      concordancia: concordanciaEntreJuizes(amostra, vP, vS, {
        familiaSuspeita: JUIZES[principal]?.familia || "anthropic",
        ...boot,
      }),
    };
  }
  return resumo;
}

const pc = (x) => (Number.isFinite(x) ? String(Math.round(x * 1000) / 10).replace(".", ",") : "—");
const pp = (x) =>
  Number.isFinite(x)
    ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${String(Math.abs(Math.round(x * 1000) / 10)).replace(".", ",")}`
    : "—";
const taxa = (w) =>
  w && Number.isFinite(w.p) ? `${pc(w.p)} [${pc(w.lower)}; ${pc(w.upper)}] (${w.k}/${w.n})` : "—";
const num = (x) => (Number.isFinite(x) ? String(x).replace(".", ",") : "—");

function tabelaQ5(linhas) {
  const out = [
    "| modelo | problemas | erros extras julgados | válidos | Q5 (%) | extras válidos por problema | sem veredito |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const l of linhas) {
    out.push(
      `| ${l.modelo} | ${l.problemas} | ${l.extrasJulgados} | ${l.extrasValidos} | ${l.q5 ? `${pc(l.q5.p)} [${pc(l.q5.lower)}; ${pc(l.q5.upper)}]` : "—"} | ${num(l.validosPorProblema)} | ${l.extrasNaoJulgados} |`
    );
  }
  return out;
}

function tabelaValidade(v) {
  return [
    "| controle | o que o juiz deve fazer | taxa (%) |",
    "| --- | --- | --- |",
    `| erros do próprio especialista | aprovar | ${taxa(v.aprovacaoEspecialista)} |`,
    `| distratores absurdo e impossível | rejeitar | ${taxa(v.rejeicaoAbsurdoEImpossivel)} |`,
    `| os quatro distratores, juiz sozinho | rejeitar | ${taxa(v.rejeicaoDistratoresSozinho)} |`,
    `| os quatro distratores, com a guarda por âncora | rejeitar | ${taxa(v.rejeicaoDistratoresComGuarda)} |`,
    `| forma equivalente da resposta certa, juiz sozinho | rejeitar | ${taxa(v.fronteiraFina)} |`,
  ];
}

const veredicto = (v, limiar) =>
  v.passaNoLimiar === null
    ? "Sem controles suficientes para aplicar a regra de leitura."
    : v.passaNoLimiar
      ? `O juiz passa na regra de leitura da Emenda 8 (rejeitar ao menos ${pc(limiar.rejeicaoSemGuarda)}% dos distratores absurdo e impossível e aprovar ao menos ${pc(limiar.aprovacaoEspecialista)}% dos erros do especialista).`
      : `O juiz NÃO passa na regra de leitura da Emenda 8 (rejeitar ao menos ${pc(limiar.rejeicaoSemGuarda)}% dos distratores absurdo e impossível e aprovar ao menos ${pc(limiar.aprovacaoEspecialista)}% dos erros do especialista). O Q5 deste juiz não deve ser lido como resultado.`;

/** O resumo em Markdown. */
export function juizEmMarkdown(r) {
  const p = r.principal;
  const out = [];
  out.push(`## Q5: os erros que o modelo propõe a mais são válidos?`, "");
  out.push(
    `Juiz: ${p.juiz.rotulo || p.juiz.id} (\`${p.juiz.model || "?"}\`). ${p.comVeredito} de ${p.pedidos} perguntas com veredito. Cada pergunta é uma resposta errada de um problema, julgada uma vez e válida para todos os modelos que a propuseram.`,
    ""
  );
  const falhas = Object.entries(p.falhas);
  if (falhas.length) {
    out.push(`Sem veredito: ${falhas.map(([m, n]) => `${n} por "${m}"`).join("; ")}.`, "");
  }
  if (p.manifesto) {
    out.push(
      `Custo do juiz: US$ ${num(p.manifesto.custoUSD)} (${p.manifesto.custoCobrado ? "cobrado pelo provedor" : "estimado pelos tokens"}). Código: ${p.manifesto.codigo.map((c) => `\`${c}\``).join(", ") || "?"}.`,
      ""
    );
  }
  out.push(
    `### Validade do juiz`,
    "",
    ...tabelaValidade(p.validade),
    "",
    veredicto(p.validade, r.limiar),
    ""
  );
  out.push(
    `### Q5 por modelo`,
    "",
    "Taxa pooled: erros extras julgados válidos sobre erros extras julgados, somando os problemas do modelo, com intervalo de Wilson de 95%. Nos quatro modelos com três réplicas os extras são a união das réplicas; em Sonnet e Neon, de uma réplica. As taxas se comparam; as contagens por problema, não.",
    "",
    ...tabelaQ5(p.q5),
    ""
  );
  if (p.pares.length) {
    out.push(
      `### Pares fixados`,
      "",
      "Diferença das taxas pooled, primeiro modelo menos o segundo, só nos problemas que os dois mediram. Entre colchetes, o intervalo de 95% por reamostragem dos problemas.",
      "",
      "| par | o que contrasta | problemas | primeiro (%) | segundo (%) | diferença (p.p.) |",
      "| --- | --- | --- | --- | --- | --- |"
    );
    for (const x of p.pares) {
      const numeros = x.problemasEmComum
        ? `${pc(x.taxaA)} | ${pc(x.taxaB)} | ${pp(x.dif)} [${pp(x.li)}; ${pp(x.ls)}]`
        : "— | — | —";
      out.push(`| ${x.a} − ${x.b} | ${x.contraste} | ${x.problemasEmComum} | ${numeros} |`);
    }
    out.push("");
  }
  if (r.segundo) {
    const s = r.segundo;
    const c = s.concordancia;
    out.push(
      `## Segundo juiz, de outra família, na sondagem`,
      "",
      `Juiz: ${s.juiz.rotulo || s.juiz.id} (\`${s.juiz.model || "?"}\`), nos ${s.problemas} problemas da sondagem. ${s.comVeredito} de ${s.pedidos} perguntas com veredito.`,
      ""
    );
    const fs2 = Object.entries(s.falhas);
    if (fs2.length)
      out.push(`Sem veredito: ${fs2.map(([m, n]) => `${n} por "${m}"`).join("; ")}.`, "");
    if (s.manifesto) {
      out.push(
        `Custo: US$ ${num(s.manifesto.custoUSD)} (${s.manifesto.custoCobrado ? "cobrado pelo provedor" : "estimado pelos tokens"}).`,
        ""
      );
    }
    out.push(
      `### Validade do segundo juiz`,
      "",
      ...tabelaValidade(s.validade),
      "",
      veredicto(s.validade, r.limiar),
      ""
    );
    out.push(
      `### Os dois juízes nos mesmos problemas`,
      "",
      `Q5 pelo juiz principal, só nos ${s.problemas} problemas da sondagem:`,
      "",
      ...tabelaQ5(s.q5DoPrincipalNaAmostra),
      "",
      `Q5 pelo segundo juiz, nos mesmos problemas:`,
      "",
      ...tabelaQ5(s.q5),
      ""
    );
    out.push(
      `### Concordância`,
      "",
      `Nos ${c.itens} itens que os dois julgaram (${c.problemas} problemas): acordo de ${pc(c.acordo)}%, kappa de Cohen ${num(c.kappa)} [${num(c.kappaIC.li)}; ${num(c.kappaIC.ls)}].`,
      "",
      "| | segundo juiz: válido | segundo juiz: não válido |",
      "| --- | --- | --- |",
      `| principal: válido | ${c.tabela.ambosValido} | ${c.tabela.soA} |`,
      `| principal: não válido | ${c.tabela.soB} | ${c.tabela.nenhum} |`,
      "",
      "| tipo de item | itens | acordo (%) | principal aprova (%) | segundo aprova (%) |",
      "| --- | --- | --- | --- | --- |"
    );
    for (const [classe, x] of Object.entries(c.porClasse).sort()) {
      out.push(
        `| ${classe} | ${x.n} | ${pc(x.acordo / x.n)} | ${pc(x.aprovaA / x.n)} | ${pc(x.aprovaB / x.n)} |`
      );
    }
    out.push(
      "",
      `### O juiz principal favorece a própria família?`,
      "",
      "Erros extras da sondagem, separados por quem os propôs: só modelos da família do juiz principal, só modelos de outras famílias, ou os dois.",
      "",
      "| quem propôs | itens | principal aprova (%) | segundo aprova (%) |",
      "| --- | --- | --- | --- |",
      `| só a família do juiz principal | ${c.porOrigem.familia.n} | ${pc(c.porOrigem.familia.aprovaA)} | ${pc(c.porOrigem.familia.aprovaB)} |`,
      `| só outras famílias | ${c.porOrigem.fora.n} | ${pc(c.porOrigem.fora.aprovaA)} | ${pc(c.porOrigem.fora.aprovaB)} |`,
      `| os dois | ${c.porOrigem.mista.n} | ${pc(c.porOrigem.mista.aprovaA)} | ${pc(c.porOrigem.mista.aprovaB)} |`,
      "",
      `Diferença de diferenças (o quanto o principal aprova a mais os da própria família, descontado o quanto o segundo juiz também aprova a mais): ${pp(c.favorecimento.did)} p.p. [${pp(c.favorecimento.li)}; ${pp(c.favorecimento.ls)}]. Intervalo que cruza o zero não mostra favorecimento.`,
      ""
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
  const principal = tira("--principal") || "opus-5.5";
  const segundo = tira("--segundo");
  const md = tira("--md");
  const json = tira("--json");
  const i = args.indexOf("--do-corpus");
  const doCorpus = i >= 0;
  if (doCorpus) args.splice(i, 1);
  if (!args[0]) {
    console.error(
      "uso: node src/resumir-juiz.mjs <pasta da campanha> [--principal id] [--segundo id] [--md arquivo] [--json arquivo] [--do-corpus]"
    );
    process.exit(2);
  }
  const pasta = path.resolve(args[0]);
  // A referência que o juiz viu fica guardada ao lado dos vereditos. Se o arquivo
  // existe, as tabelas saem dele e não precisam do corpus; `--do-corpus` força a
  // leitura do corpus e regrava o arquivo.
  const arqRef = path.join(pasta, "juiz", "referencia-do-corpus.json");
  let referencia;
  if (!doCorpus && fs.existsSync(arqRef)) {
    referencia = referenciaDeArquivo(arqRef);
  } else {
    const trabalho = montarTrabalho(lerGrupos(pasta));
    fs.mkdirSync(path.dirname(arqRef), { recursive: true });
    fs.writeFileSync(arqRef, JSON.stringify(referenciaEmArquivo(trabalho), null, 2) + "\n");
    referencia = referenciaDeArquivo(arqRef);
  }
  const resumo = resumirJuiz(pasta, { principal, segundo, referencia });
  const texto = juizEmMarkdown(resumo);
  if (md) fs.writeFileSync(md, texto + "\n");
  if (json) fs.writeFileSync(json, JSON.stringify(resumo, null, 2) + "\n");
  console.log(texto);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
