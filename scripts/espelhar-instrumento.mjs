#!/usr/bin/env node
/**
 * scripts/espelhar-instrumento.mjs — ESPELHO byte a byte do instrumento da
 * validação CTAT (rodada de 12/12/2026) e da parte da plataforma que ele mede.
 *
 * A partir do repositório da plataforma (--fonte <dir do repo>), copia para
 * instrumento-2026-12/backend/<caminho relativo a backend/>:
 *
 *   - a pasta do instrumento (roteiros, métricas, juiz, testes, documentação);
 *   - o fecho de imports relativos desses arquivos (estáticos e dinâmicos com
 *     caminho literal): os agentes que simulam alunos, o montador do grafo, os
 *     catálogos de erro e os utilitários de avaliação;
 *   - os diretórios que a plataforma varre em tempo de execução e os arquivos de
 *     dados lidos por `fs`, que o fecho de imports não alcança.
 *
 * NUNCA copia:
 *
 *   - o corpus do especialista (pastas `dominio_*`): é material de terceiros
 *     (CTAT/Mathtutor). Só o README.md de cada pasta entra. Os arquivos ficam
 *     IDENTIFICADOS em CORPUS.sha256 (caminho, tamanho e SHA-256);
 *   - a infraestrutura de acesso a modelo da plataforma. Os módulos em
 *     ADAPTADORES existem em instrumento-2026-12/ como adaptadores públicos,
 *     escritos para este repositório, e este roteiro nunca os sobrescreve;
 *   - resultados (`results/`), que vivem em resultados/.
 *
 *   --write   copia e grava COMMIT-FONTE.txt, ESPELHO.sha256 e CORPUS.sha256
 *   --verify  confere cada arquivo espelhado contra ESPELHO.sha256 e, com
 *             --fonte, contra a fonte
 *
 * Nunca edita um arquivo espelhado: só copia.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const argv = process.argv.slice(2);
const opt = (k, d) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : d;
};
const FONTE = opt("--fonte", null);
const WRITE = argv.includes("--write");
const VERIFY = argv.includes("--verify");
const RAIZ = process.cwd();
const DESTINO = path.join(RAIZ, "instrumento-2026-12");
const ESPELHO = path.join(DESTINO, "backend");
const INSTRUMENTO = "evaluation/validacao_ctat_2026";

/** Infraestrutura da plataforma: aqui existe um adaptador público no mesmo caminho. */
export const ADAPTADORES = new Set([
  "agents/pipeline-core.js",
  "agents/ontology-client.js",
  "agents/config/request-context.js",
  "agents/config/agent-registry.js",
  "lib/logger.js",
  "lib/llm/cost-tracker.js",
]);
/**
 * Arquivos que nenhum arquivo espelhado importa direto, mas que os adaptadores
 * públicos importam: a leitura de JSON (com a recuperação de resposta truncada)
 * e o cliente da Anthropic entram byte a byte, e é o adaptador que os chama.
 */
const USADOS_PELOS_ADAPTADORES = ["agents/extract-json.js", "agents/anthropic-client.js"];
/** Dados lidos por `fs`, não por import. */
const DADOS = ["data/misconceptions.json"];
/** Diretórios varridos em tempo de execução (readdirSync + import dinâmico). */
const DIRETORIOS_VARRIDOS = ["agents/component-registry/components"];
/** Documentos fora de backend/ que acompanham o instrumento. */
const DOCUMENTOS = ["docs/PRE-REGISTRO-VALIDACAO-GRAFOS.md"];
/** Os seis pacotes da rodada de 12/12/2026, na ordem do desenho. */
const PACOTES_DA_RODADA = [
  "dominio_01_fracoes_reta_6_17",
  "dominio_09_fracoes_equivalentes_6_18",
  "dominio_07_fatores_escala_6_27",
  "dominio_08_fatores_conversao_7_12",
  "dominio_06_raciocinio_proporcional_7_15",
  "dominio_05_fatores_escala_percentuais_8_12",
];

const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

function andar(dir, base = dir) {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...andar(abs, base));
    else if (d.isFile()) out.push(path.relative(base, abs).replace(/\\/g, "/"));
  }
  return out;
}

/** Os arquivos do instrumento que entram: tudo, menos corpus, resultados e catálogos de terceiros. */
function arquivosDoInstrumento(backend) {
  const dir = path.join(backend, INSTRUMENTO);
  return andar(dir)
    .filter((rel) => {
      const topo = rel.split("/")[0];
      if (topo === "results" || topo === "node_modules") return false;
      if (topo.startsWith("_pacotes")) return false; // catálogo de pacotes não instalados
      if (topo.startsWith("dominio_")) return rel === `${topo}/README.md`;
      return true;
    })
    .map((rel) => `${INSTRUMENTO}/${rel}`);
}

function fecho(backend, entradas) {
  const vistos = new Set();
  const fila = [...entradas];
  while (fila.length) {
    const rel = fila.shift();
    if (vistos.has(rel) || ADAPTADORES.has(rel)) continue;
    const abs = path.join(backend, rel);
    if (!fs.existsSync(abs)) {
      console.warn("  (fecho) não existe na fonte:", rel);
      continue;
    }
    vistos.add(rel);
    if (!/\.m?js$/.test(rel)) continue;
    const src = fs.readFileSync(abs, "utf8");
    const re =
      /(?:import|export)[^"'`;]*?from\s*["'](\.[^"']+)["']|^\s*import\s+["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)/gm;
    for (const m of src.matchAll(re)) {
      const spec = m[1] || m[2] || m[3];
      let alvo = path.normalize(path.join(path.dirname(rel), spec)).replace(/\\/g, "/");
      if (!fs.existsSync(path.join(backend, alvo)) && fs.existsSync(path.join(backend, alvo + ".js"))) {
        alvo += ".js";
      }
      const absAlvo = path.join(backend, alvo);
      if (fs.existsSync(absAlvo) && fs.statSync(absAlvo).isFile()) fila.push(alvo);
      else if (fs.existsSync(path.join(absAlvo, "index.js"))) fila.push(`${alvo}/index.js`);
    }
  }
  return [...vistos].sort();
}

if (WRITE) {
  if (!FONTE) {
    console.error("--write exige --fonte <repositório da plataforma>");
    process.exit(2);
  }
  const backend = path.join(FONTE, "backend");
  const commit = execSync("git rev-parse HEAD", { cwd: FONTE }).toString().trim();
  const sujo = execSync("git status --porcelain --untracked-files=no", { cwd: FONTE }).toString().trim();
  if (sujo) {
    console.error("a fonte tem mudança não gravada; grave antes de espelhar");
    process.exit(2);
  }
  const varridos = DIRETORIOS_VARRIDOS.flatMap((d) => {
    const abs = path.join(backend, d);
    return fs.existsSync(abs)
      ? fs
          .readdirSync(abs)
          .filter((f) => f.endsWith(".js"))
          .map((f) => `${d}/${f}`)
      : [];
  });
  const arquivos = [
    ...new Set([
      ...fecho(backend, [...arquivosDoInstrumento(backend), ...varridos, ...USADOS_PELOS_ADAPTADORES]),
      ...DADOS,
    ]),
  ].sort();

  // Limpa o que era espelhado e deixou de ser, sem tocar nos adaptadores.
  const antes = fs.existsSync(path.join(DESTINO, "ESPELHO.sha256"))
    ? fs
        .readFileSync(path.join(DESTINO, "ESPELHO.sha256"), "utf8")
        .trim()
        .split("\n")
        .map((l) => l.split(/\s{2}/)[1])
    : [];
  const linhas = [];
  let copiados = 0;
  let iguais = 0;
  for (const rel of arquivos) {
    const src = path.join(backend, rel);
    const dst = path.join(ESPELHO, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (fs.existsSync(dst) && sha(dst) === sha(src)) iguais++;
    else {
      fs.copyFileSync(src, dst);
      copiados++;
    }
    linhas.push(`${sha(dst)}  backend/${rel}`);
  }
  for (const rel of DOCUMENTOS) {
    const src = path.join(FONTE, rel);
    const dst = path.join(DESTINO, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    linhas.push(`${sha(dst)}  ${rel}`);
  }
  const agora = new Set(linhas.map((l) => l.split(/\s{2}/)[1]));
  for (const velho of antes) {
    if (!agora.has(velho) && fs.existsSync(path.join(DESTINO, velho))) fs.rmSync(path.join(DESTINO, velho));
  }

  // Identificação do corpus: nome, tamanho e SHA-256 de cada arquivo, sem o conteúdo.
  const corpus = [];
  for (const pacote of PACOTES_DA_RODADA) {
    const dir = path.join(backend, INSTRUMENTO, pacote);
    for (const rel of andar(dir).sort()) {
      // Só o que o instrumento LÊ: os grafos, o manifesto do pacote e a tela.
      // Capturas de tela (Assets/) e relatórios nossos ficam de fora da lista.
      if (rel === "README.md" || rel.startsWith("report-") || rel.endsWith(".json")) continue;
      if (rel.startsWith("Assets/")) continue;
      const abs = path.join(dir, rel);
      corpus.push(`${sha(abs)}  ${fs.statSync(abs).size}  ${pacote}/${rel}`);
    }
  }

  fs.writeFileSync(path.join(DESTINO, "COMMIT-FONTE.txt"), commit + "\n");
  fs.writeFileSync(path.join(DESTINO, "ESPELHO.sha256"), linhas.join("\n") + "\n");
  fs.writeFileSync(path.join(DESTINO, "CORPUS.sha256"), corpus.join("\n") + "\n");
  console.log(
    `espelho do instrumento: ${linhas.length} arquivos | copiados/atualizados ${copiados} | já idênticos ${iguais} | corpus identificado: ${corpus.length} arquivos | commit-fonte ${commit.slice(0, 12)}`
  );
}

if (VERIFY) {
  const lista = fs
    .readFileSync(path.join(DESTINO, "ESPELHO.sha256"), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.split(/\s{2}/));
  let falhas = 0;
  for (const [h, rel] of lista) {
    const p = path.join(DESTINO, rel);
    if (!fs.existsSync(p) || sha(p) !== h) {
      console.error("  ✗ espelho alterado:", rel);
      falhas++;
      continue;
    }
    if (FONTE) {
      const q = path.join(FONTE, rel);
      if (!fs.existsSync(q) || sha(q) !== h) {
        console.error("  ✗ difere da fonte:", rel);
        falhas++;
      }
    }
  }
  for (const rel of ADAPTADORES) {
    if (lista.some(([, r]) => r === `backend/${rel}`)) {
      console.error("  ✗ adaptador listado como espelhado:", rel);
      falhas++;
    }
    if (!fs.existsSync(path.join(ESPELHO, rel))) {
      console.error("  ✗ falta o adaptador público:", rel);
      falhas++;
    }
  }
  console.log(`verify do instrumento: ${lista.length} arquivos espelhados, ${falhas} falha(s)`);
  if (falhas) process.exit(1);
}
