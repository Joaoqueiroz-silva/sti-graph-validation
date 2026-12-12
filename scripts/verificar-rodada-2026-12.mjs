#!/usr/bin/env node
/**
 * scripts/verificar-rodada-2026-12.mjs — confere a rodada de 12/12/2026 a partir
 * do que está publicado, sem chave de API e sem o corpus do especialista.
 *
 * Três conferências, todas offline:
 *
 *   1. integridade dos dados: o SHA-256 de cada arquivo de grupo contra o
 *      manifesto da campanha, e o dos vereditos de cada juiz contra o manifesto
 *      do juiz;
 *   2. reanálise: roda as três análises com o CÓDIGO ESPELHADO do instrumento
 *      (instrumento-2026-12/) e exige que cada tabela saia idêntica, byte a
 *      byte, à tabela versionada em tabelas/;
 *   3. cobertura: toda pergunta feita ao juiz principal tem veredito.
 *
 * Qualquer diferença reprova (saída 1).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RODADA = path.join(REPO, "resultados", "modelos-equivalentes-2026-12-12");
const INSTRUMENTO = path.join(REPO, "instrumento-2026-12", "backend", "evaluation", "validacao_ctat_2026");
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

const falhas = [];
const ok = [];

// 1. integridade
const manifesto = JSON.parse(fs.readFileSync(path.join(RODADA, "MANIFESTO.json"), "utf8"));
let grupos = 0;
for (const g of manifesto.grupos) {
  const arq = path.join(RODADA, path.basename(g.arquivo));
  if (!fs.existsSync(arq)) falhas.push(`falta o arquivo de grupo ${path.basename(g.arquivo)}`);
  else if (sha(arq) !== g.sha256) falhas.push(`SHA-256 diferente do manifesto: ${path.basename(g.arquivo)}`);
  else grupos++;
}
ok.push(`${grupos} de ${manifesto.grupos.length} arquivos de grupo com o SHA-256 do manifesto`);

const pastaJuiz = path.join(RODADA, "juiz");
const juizes = fs.existsSync(pastaJuiz)
  ? fs.readdirSync(pastaJuiz).filter((d) => fs.existsSync(path.join(pastaJuiz, d, "MANIFESTO.json")))
  : [];
for (const id of juizes) {
  const m = JSON.parse(fs.readFileSync(path.join(pastaJuiz, id, "MANIFESTO.json"), "utf8"));
  const arq = path.join(pastaJuiz, id, "vereditos.jsonl");
  if (!fs.existsSync(arq)) falhas.push(`juiz ${id}: falta vereditos.jsonl`);
  else if (m.vereditosSha256 && sha(arq) !== m.vereditosSha256) {
    falhas.push(`juiz ${id}: SHA-256 dos vereditos diferente do manifesto`);
  } else ok.push(`juiz ${id}: vereditos com o SHA-256 do manifesto`);
  for (const g of m.grupos || []) {
    const grupo = path.join(RODADA, g.arquivo);
    if (!fs.existsSync(grupo) || sha(grupo) !== g.sha256) {
      falhas.push(`juiz ${id}: julgou um arquivo de grupo diferente do publicado (${g.arquivo})`);
    }
  }
}

// 2. reanálise com o código espelhado
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rodada-2026-12-"));
const segundo = juizes.includes("glm-4.5-raciocinando") ? ["--segundo", "glm-4.5-raciocinando"] : [];
const analises = [
  { nome: "tabelas/resultados.json", roteiro: "src/resumir-campanha.mjs", extra: [] },
  { nome: "tabelas/q4-sensibilidade.json", roteiro: "src/q4-enderecamento.mjs", extra: [] },
  { nome: "tabelas/q5.json", roteiro: "src/resumir-juiz.mjs", extra: segundo },
];
for (const a of analises) {
  const publicado = path.join(RODADA, a.nome);
  if (!fs.existsSync(publicado)) {
    falhas.push(`falta a tabela publicada ${a.nome}`);
    continue;
  }
  const saida = path.join(tmp, path.basename(a.nome));
  try {
    execFileSync(process.execPath, [path.join(INSTRUMENTO, a.roteiro), RODADA, ...a.extra, "--json", saida], {
      cwd: REPO,
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, LOG_LEVEL: "error" },
    });
  } catch (err) {
    falhas.push(`${a.roteiro} não rodou: ${String(err.stderr || err.message).slice(0, 300)}`);
    continue;
  }
  if (sha(saida) === sha(publicado)) ok.push(`${a.nome}: reanálise idêntica, byte a byte`);
  else falhas.push(`${a.nome}: a reanálise NÃO reproduz a tabela publicada`);
}
fs.rmSync(tmp, { recursive: true, force: true });

// 3. cobertura do juiz principal
const q5 = path.join(RODADA, "tabelas", "q5.json");
if (fs.existsSync(q5)) {
  const p = JSON.parse(fs.readFileSync(q5, "utf8")).principal;
  if (p.comVeredito === p.pedidos) ok.push(`juiz principal: ${p.comVeredito} de ${p.pedidos} perguntas com veredito`);
  else falhas.push(`juiz principal: só ${p.comVeredito} de ${p.pedidos} perguntas com veredito`);
}

for (const linha of ok) console.log(`  ✓ ${linha}`);
for (const linha of falhas) console.error(`  ✗ ${linha}`);
console.log(`rodada de 12/12/2026: ${ok.length} conferência(s) ok, ${falhas.length} falha(s)`);
if (falhas.length) process.exit(1);
