#!/usr/bin/env node
/**
 * scripts/publicar-rodada-2026-12.mjs — traz a rodada de 12/12/2026 da pasta em
 * que ela rodou para resultados/modelos-equivalentes-2026-12-12/.
 *
 *   node scripts/publicar-rodada-2026-12.mjs --fonte <pasta da campanha>
 *
 * Copia, sem alterar um byte:
 *   - os arquivos de grupo e o MANIFESTO.json da campanha;
 *   - de cada juiz: vereditos.jsonl, falhas.jsonl e MANIFESTO.json;
 *   - a referência que o juiz viu (juiz/referencia-do-corpus.json);
 *   - as tabelas (tabelas/*.md e tabelas/*.json).
 *
 * Deixa de fora, de propósito: os registros de execução (logs/, *.log), os
 * ensaios de custo (que por regra do pré-registro não entram em tabela), e o
 * estado dos lotes do juiz (lotes.json), que só serve para retomar um envio.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const argv = process.argv.slice(2);
const i = argv.indexOf("--fonte");
const FONTE = i >= 0 ? path.resolve(argv[i + 1]) : null;
if (!FONTE) {
  console.error("uso: node scripts/publicar-rodada-2026-12.mjs --fonte <pasta da campanha>");
  process.exit(2);
}
const DESTINO = path.join(process.cwd(), "resultados", "modelos-equivalentes-2026-12-12");
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

const copiar = (rel) => {
  const src = path.join(FONTE, rel);
  const dst = path.join(DESTINO, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  if (sha(src) !== sha(dst)) throw new Error(`cópia diferente da origem: ${rel}`);
  return rel;
};

const copiados = [];
const manifesto = JSON.parse(fs.readFileSync(path.join(FONTE, "MANIFESTO.json"), "utf8"));
for (const g of manifesto.grupos) {
  const nome = path.basename(g.arquivo);
  if (sha(path.join(FONTE, nome)) !== g.sha256) throw new Error(`${nome} não bate com o manifesto da campanha`);
  copiados.push(copiar(nome));
}
copiados.push(copiar("MANIFESTO.json"));

const pastaJuiz = path.join(FONTE, "juiz");
if (fs.existsSync(pastaJuiz)) {
  for (const id of fs.readdirSync(pastaJuiz)) {
    const dir = path.join(pastaJuiz, id);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of ["vereditos.jsonl", "falhas.jsonl", "MANIFESTO.json"]) {
      if (fs.existsSync(path.join(dir, f))) copiados.push(copiar(path.join("juiz", id, f)));
    }
  }
  if (fs.existsSync(path.join(pastaJuiz, "referencia-do-corpus.json"))) {
    copiados.push(copiar(path.join("juiz", "referencia-do-corpus.json")));
  }
}

const pastaTabelas = path.join(FONTE, "tabelas");
if (fs.existsSync(pastaTabelas)) {
  for (const f of fs.readdirSync(pastaTabelas).sort()) {
    if (/\.(md|json)$/.test(f)) copiados.push(copiar(path.join("tabelas", f)));
  }
}

const bytes = copiados.reduce((s, rel) => s + fs.statSync(path.join(DESTINO, rel)).size, 0);
console.log(`rodada publicada em ${path.relative(process.cwd(), DESTINO)}: ${copiados.length} arquivos, ${(bytes / 1e6).toFixed(1)} MB`);
