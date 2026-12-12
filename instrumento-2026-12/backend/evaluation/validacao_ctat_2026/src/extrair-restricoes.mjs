#!/usr/bin/env node
/**
 * src/extrair-restricoes.mjs — CLI que traduz as interfaces do corpus em JSON.
 *
 * Lê o HTML da interface do aluno de cada pacote e grava, em `restricoes/`, um
 * arquivo por tela com os campos, os tipos de dado aceitos, os agrupamentos e a
 * ordem de preenchimento em etapas.
 *
 * Uso:
 *   node src/extrair-restricoes.mjs                 # todos os pacotes
 *   node src/extrair-restricoes.mjs --dominio 8_12  # um só
 *   node src/extrair-restricoes.mjs --conferir      # confere contra o corpus e NÃO grava
 *   node src/extrair-restricoes.mjs --prompt 8.12   # mostra o bloco que iria no prompt
 *
 * A conferência (--conferir) faz uma coisa e só uma: verifica se todo campo que o
 * Envelope A conhece aparece na tela extraída, e vice-versa. Ela ABRE o `.brd`,
 * porque é dali que sai o Envelope A, mas apenas para COMPARAR. Nenhuma
 * informação lida na conferência entra no JSON gravado: se houver divergência,
 * ela é reportada como achado, não corrigida em silêncio.
 *
 * @see src/restricoes-de-tela.js  a lógica de extração e a regra de proveniência
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extrairRestricoesDeTela, alinharComEnvelope, paraPrompt } from "./restricoes-de-tela.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const BASE = path.resolve(AQUI, "..");
const SAIDA = path.join(BASE, "restricoes");

/** Pacotes cuja interface não está no corpus, com o motivo declarado. */
const SEM_INTERFACE = {
  6.17: {
    motivo:
      "O corpus deste pacote não traz o HTML da interface do aluno. O arquivo " +
      "`_interface/interface.html` existe mas é um esqueleto: tem 2 identificadores, " +
      "nenhum deles campo, e o enunciado que ele contém é de outro problema. " +
      "Não é possível derivar tipo, formato nem ordem a partir da tela.",
    camposConhecidos: ["numline", "F1", "F2", "denom", "showAnswer", "writeFractionStep", "done"],
    observacao:
      "Os identificadores acima vêm das Selections do `.brd`, que o pré-registro §3.1 " +
      "já admite no Envelope A. NADA além do nome é conhecido: nem tipo, nem ordem, " +
      "nem quem aciona. Este pacote deve rodar sem bloco de restrições, e a diferença " +
      "em relação aos demais precisa constar em qualquer comparação entre pacotes.",
  },
};

/**
 * Lista os identificadores de componente que o Envelope A já conhece.
 * Abre o `.brd` porque é dali que o Envelope A sai, mas lê SÓ a lista de nomes,
 * que o pré-registro §3.1 já admite como dado de entrada do agente.
 */
async function idsConhecidos(pasta) {
  try {
    const { listarProblemas, construirEnvelopes } = await import("./envelopes.js");
    const { casos } = listarProblemas(path.join(BASE, pasta));
    if (!casos?.length) return [];
    const c = casos[0];
    const { A } = construirEnvelopes(c.brdPath, c.manifesto, {
      caso: c.caso,
      camposDaInterface: c.camposDaInterface,
      semantica: c.semantica,
    });
    return (A.components || []).map((x) => x.id);
  } catch {
    return [];
  }
}

function pacoteDaPasta(pasta) {
  const m = pasta.match(/(\d)_(\d\d)$/);
  return m ? `${m[1]}.${m[2]}` : pasta;
}

function listarDominios() {
  return fs
    .readdirSync(BASE, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("dominio_"))
    .map((d) => d.name)
    .sort();
}

function htmlDoDominio(pasta) {
  const dir = path.join(BASE, pasta, "HTML");
  if (!fs.existsSync(dir)) return null;
  const f = fs.readdirSync(dir).find((x) => /\.html?$/i.test(x));
  return f ? path.join(dir, f) : null;
}

/** Modelo mínimo e honesto para pacote sem interface no corpus. */
function modeloSemInterface(pacote, _pasta) {
  const info = SEM_INTERFACE[pacote] || {
    motivo: "Interface ausente no corpus.",
    camposConhecidos: [],
  };
  return {
    pacote,
    titulo: null,
    arquivo: null,
    interfaceDisponivel: false,
    proveniencia: {
      fonte: "nenhuma: o corpus deste pacote não inclui a interface do aluno",
      naoUsado: ["*.brd (grafo do especialista)", "package.xml (manifesto autorado)"],
      declaracao:
        "Nenhuma restrição foi emitida. Os nomes de campo listados vêm das Selections " +
        "do `.brd`, que o pré-registro já admite no Envelope A, e nada além do nome é afirmado.",
    },
    resumo: {
      camposInterativos: 0,
      comId: 0,
      semId: 0,
      grupos: 0,
      estrategiaDeOrdem: "indisponivel",
      tiposUsados: [],
      fontesUsadas: [],
    },
    textoFixo: [],
    grupos: [],
    campos: [],
    camposConhecidosSemRestricao: info.camposConhecidos,
    ordemDePreenchimento: {
      estrategia: "indisponivel",
      justificativa: info.motivo,
      niveis: [],
      sequencia: [],
      cobertura: "0/0",
    },
    limitacoes: [info.motivo, info.observacao].filter(Boolean),
  };
}

/**
 * Confere o modelo extraído da TELA contra os campos que o Envelope A conhece.
 * Só reporta. Nunca corrige.
 */
async function conferir(pasta, modelo) {
  const { listarProblemas, construirEnvelopes } = await import("./envelopes.js");
  const dir = path.join(BASE, pasta);
  let casos;
  try {
    ({ casos } = listarProblemas(dir));
  } catch {
    return { erro: "não foi possível listar os problemas" };
  }
  if (!casos?.length) return { erro: "sem problemas" };
  const c = casos[0];
  const { A } = construirEnvelopes(c.brdPath, c.manifesto, {
    caso: c.caso,
    camposDaInterface: c.camposDaInterface,
    semantica: c.semantica,
  });
  const naTela = new Set(modelo.campos.map((x) => String(x.chave).toLowerCase()));
  const noEnvelope = new Set((A.components || []).map((x) => String(x.id).toLowerCase()));
  return {
    camposNaTela: naTela.size,
    camposNoEnvelope: noEnvelope.size,
    soNoEnvelope: [...noEnvelope].filter((k) => !naTela.has(k)),
    soNaTela: [...naTela].filter((k) => !noEnvelope.has(k)),
  };
}

async function main() {
  const argv = process.argv.slice(2);
  const alvo = argv.includes("--dominio") ? argv[argv.indexOf("--dominio") + 1] : null;
  const soConferir = argv.includes("--conferir");
  const mostrarPrompt = argv.includes("--prompt") ? argv[argv.indexOf("--prompt") + 1] : null;

  if (!soConferir && !mostrarPrompt) fs.mkdirSync(SAIDA, { recursive: true });

  const linhas = [];
  for (const pasta of listarDominios()) {
    const pacote = pacoteDaPasta(pasta);
    if (alvo && pacote !== alvo.replace("_", ".") && pasta !== alvo) continue;

    // Os identificadores que o Envelope A já usa, para o modelo falar a mesma
    // língua. São só NOMES, e já eram entregues ao agente antes desta mudança.
    const idsDoEnvelope = await idsConhecidos(pasta);

    const html = htmlDoDominio(pasta);
    const modelo = html
      ? extrairRestricoesDeTela(html, {
          pacote,
          arquivoRelativo: path.relative(BASE, html),
        })
      : modeloSemInterface(pacote, pasta);
    if (html) {
      modelo.interfaceDisponivel = true;
      if (idsDoEnvelope.length) alinharComEnvelope(modelo, idsDoEnvelope);
    }
    modelo.geradoPor = "src/extrair-restricoes.mjs";
    modelo.pastaDoDominio = pasta;

    if (mostrarPrompt) {
      if (pacote === mostrarPrompt.replace("_", ".")) {
        console.log(paraPrompt(modelo));
        return;
      }
      continue;
    }

    let conf = null;
    if (soConferir && html) conf = await conferir(pasta, modelo);

    if (!soConferir) {
      const arq = path.join(SAIDA, `${pacote.replace(".", "_")}.json`);
      fs.writeFileSync(arq, JSON.stringify(modelo, null, 2) + "\n");
    }

    linhas.push(
      [
        pacote.padEnd(6),
        `campos=${String(modelo.resumo.camposInterativos).padStart(3)}`,
        `semId=${String(modelo.resumo.semId).padStart(2)}`,
        `grupos=${String(modelo.resumo.grupos).padStart(2)}`,
        `etapas=${String(modelo.ordemDePreenchimento.niveis.length).padStart(2)}`,
        `ordem=${modelo.resumo.estrategiaDeOrdem.padEnd(22)}`,
        conf
          ? `envelope=${conf.camposNoEnvelope} soNoEnvelope=${conf.soNoEnvelope.length} soNaTela=${conf.soNaTela.length}`
          : "",
      ].join("  ")
    );
    const na = modelo.alinhamento?.naoCasados;
    if (na?.doEnvelope?.length)
      linhas.push(`         ← no grafo e não na tela: ${na.doEnvelope.join(", ")}`);
    if (na?.daTela?.length)
      linhas.push(`         ← na tela e não no grafo: ${na.daTela.join(", ")}`);
  }

  console.log(
    soConferir
      ? "\nCONFERÊNCIA (nada foi gravado)\n"
      : `\nGRAVADO em ${path.relative(process.cwd(), SAIDA)}/\n`
  );
  console.log(linhas.join("\n"));
  console.log();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
