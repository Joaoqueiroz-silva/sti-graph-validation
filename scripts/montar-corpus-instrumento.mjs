#!/usr/bin/env node
/**
 * scripts/montar-corpus-instrumento.mjs — monta o corpus do especialista no
 * lugar em que o instrumento da rodada de 12/12/2026 o procura.
 *
 * O corpus é material de terceiros (CTAT/Mathtutor) e NÃO faz parte do espelho
 * do instrumento. Este roteiro não baixa nada. Ele lê CORPUS.sha256 (caminho,
 * tamanho e SHA-256 de cada arquivo que a rodada usou) e, para cada arquivo:
 *
 *   - se já está no lugar com o SHA-256 certo, não faz nada;
 *   - se existe um arquivo idêntico em outro lugar deste repositório (cases/,
 *     datasets/) ou numa pasta passada em --de, copia para o lugar;
 *   - senão, lista como faltando, com o endereço do pacote de origem.
 *
 * Quatro dos seis pacotes (6.17, 6.18, 7.12 e 8.12) têm os arquivos `.brd`
 * idênticos em cases/. Os pacotes 6.27 e 7.15 não estão neste repositório: é
 * preciso obtê-los na origem e apontar a pasta com --de.
 *
 *   node scripts/montar-corpus-instrumento.mjs            # só confere
 *   node scripts/montar-corpus-instrumento.mjs --copiar   # copia o que achar
 *   node scripts/montar-corpus-instrumento.mjs --copiar --de ~/Downloads/mathtutor
 *
 * Os arquivos copiados ficam fora do Git (.gitignore). Leia DATA-LICENSE.md e
 * THIRD_PARTY_NOTICES.md antes de usar ou redistribuir qualquer um deles.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const argv = process.argv.slice(2);
const COPIAR = argv.includes("--copiar");
const extras = argv.flatMap((a, i) => (a === "--de" && argv[i + 1] ? [path.resolve(argv[i + 1])] : []));
const RAIZ = process.cwd();
const BASE = path.join(RAIZ, "instrumento-2026-12");
const ALVO = path.join(BASE, "backend", "evaluation", "validacao_ctat_2026");
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

const ORIGEM = {
  dominio_01_fracoes_reta_6_17: "https://mathtutor.web.cmu.edu/tutors/packages/6.17%20HTML/",
  dominio_09_fracoes_equivalentes_6_18: "https://mathtutor.web.cmu.edu/tutors/packages/6.18%20HTML/",
  dominio_07_fatores_escala_6_27: "https://mathtutor.web.cmu.edu/tutors/packages/6.27%20HTML/",
  dominio_08_fatores_conversao_7_12: "https://mathtutor.web.cmu.edu/tutors/packages/7.12%20HTML/",
  dominio_06_raciocinio_proporcional_7_15: "https://mathtutor.web.cmu.edu/tutors/packages/7.15%20HTML/",
  dominio_05_fatores_escala_percentuais_8_12: "https://mathtutor.web.cmu.edu/tutors/packages/8.12%20HTML/",
};

const lista = fs
  .readFileSync(path.join(BASE, "CORPUS.sha256"), "utf8")
  .trim()
  .split("\n")
  .map((l) => {
    const [h, bytes, ...resto] = l.split(/\s{2}/);
    return { sha256: h, bytes: Number(bytes), rel: resto.join("  ") };
  });

function andar(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, d.name);
    if (d.isDirectory()) {
      if (d.name === "node_modules" || d.name === ".git") continue;
      out.push(...andar(abs));
    } else if (d.isFile()) out.push(abs);
  }
  return out;
}

// Índice por tamanho primeiro: só calcula o SHA-256 de quem tem o tamanho de um procurado.
const tamanhos = new Set(lista.map((x) => x.bytes));
const indice = new Map();
for (const dir of [path.join(RAIZ, "cases"), path.join(RAIZ, "datasets"), ...extras]) {
  for (const abs of andar(dir)) {
    if (!tamanhos.has(fs.statSync(abs).size)) continue;
    const h = sha(abs);
    if (!indice.has(h)) indice.set(h, abs);
  }
}

const porPacote = {};
for (const x of lista) {
  const pacote = x.rel.split("/")[0];
  const p = (porPacote[pacote] ||= { noLugar: 0, copiados: 0, achados: 0, faltam: [] });
  const destino = path.join(ALVO, x.rel);
  if (fs.existsSync(destino) && sha(destino) === x.sha256) {
    p.noLugar++;
    continue;
  }
  const fonte = indice.get(x.sha256);
  if (!fonte) {
    p.faltam.push(x.rel);
    continue;
  }
  if (COPIAR) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(fonte, destino);
    p.copiados++;
  } else p.achados++;
}

let faltando = 0;
for (const [pacote, p] of Object.entries(porPacote)) {
  faltando += p.faltam.length + p.achados;
  console.log(
    `${pacote}: ${p.noLugar} no lugar · ${p.copiados} copiados · ${p.achados} achados no repositório (use --copiar) · ${p.faltam.length} faltando`
  );
  if (p.faltam.length) {
    console.log(`   origem: ${ORIGEM[pacote] || "?"}`);
    for (const rel of p.faltam.slice(0, 5)) console.log(`   falta: ${rel}`);
    if (p.faltam.length > 5) console.log(`   ... e mais ${p.faltam.length - 5}`);
  }
}
console.log(
  faltando
    ? `\ncorpus incompleto: ${faltando} arquivo(s) fora do lugar. Os testes e a geração que leem o corpus não rodam.`
    : "\ncorpus completo: todos os arquivos estão no lugar, com o SHA-256 da rodada."
);
process.exit(faltando ? 1 : 0);
