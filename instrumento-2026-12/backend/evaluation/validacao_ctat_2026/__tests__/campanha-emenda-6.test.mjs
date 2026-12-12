/**
 * campanha-emenda-6.test.mjs — regressão da perda de dados de 24/08/2026.
 *
 * Naquela campanha (a) dois grupos tiveram o resultado por problema sobrescrito,
 * porque grupos diferentes gravavam no mesmo arquivo; (b) o script que rodou os
 * grupos em fila nunca foi versionado; (c) nenhum arquivo dizia com que versão do
 * código tinha rodado; e (d) as tabelas foram montadas à mão, com o efeito da tela
 * resumido em cinco pacotes em vez de seis.
 *
 * Estes testes travam o conserto de cada uma, sem chamar modelo nenhum.
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  PLANO,
  nomeDoGrupo,
  arquivoDoExecutor,
  lerOpcoes,
  planejar,
  impedimentos,
} from "../rodar-campanha.mjs";
import { agregarBraco, gravarCampanha, versaoDoCodigo } from "../src/run.js";
import { lerPasta, efeitoDaTela, emMarkdown } from "../src/resumir-campanha.mjs";

const resultsDir = "/repo/backend/evaluation/validacao_ctat_2026/results";

describe("o plano é o desenho de 24/08/2026", () => {
  it("tem os 16 grupos: seis pacotes com e sem tela, o 8.12 no modelo forte e três fora do desenho", () => {
    expect(PLANO.length).toBe(16);
    const dentro = PLANO.filter((g) => g.desenho === "dentro");
    const flash = dentro.filter((g) => g.modelo === "gemini-flash-lite");
    expect(flash.filter((g) => g.grupo === "controle").map((g) => g.dominio)).toEqual([
      "6_17",
      "6_18",
      "6_27",
      "7_12",
      "7_15",
      "8_12",
    ]);
    expect(flash.filter((g) => g.grupo === "tela").length).toBe(6);
    expect(dentro.filter((g) => g.modelo === "qwen-3-max")).toEqual([
      { dominio: "8_12", grupo: "tela", modelo: "qwen-3-max", desenho: "dentro", flags: [] },
    ]);
    expect(PLANO.filter((g) => g.desenho === "fora").map((g) => g.dominio)).toEqual([
      "6_21",
      "8_11",
      "6_05",
    ]);
  });

  it("controle é o braço sem o bloco de interface, e só ele leva --sem-tela", () => {
    for (const g of PLANO) {
      expect(g.flags.includes("--sem-tela"), nomeDoGrupo(g)).toBe(g.grupo === "controle");
    }
  });

  it("dois grupos nunca gravam no mesmo arquivo, nem no executor nem no destino", () => {
    // Foi o que sobrescreveu o 8.12 e o 6.17 com tela em 24/08.
    for (const ensaio of [false, true]) {
      const arquivos = PLANO.map((g) => arquivoDoExecutor(g, { resultsDir, ensaio }));
      expect(new Set(arquivos).size, `ensaio=${ensaio}`).toBe(PLANO.length);
    }
    expect(new Set(PLANO.map(nomeDoGrupo)).size).toBe(PLANO.length);
  });

  it("filtra por pacote e por grupo, e o ensaio roda um grupo só", () => {
    expect(planejar({ so: ["6_18"] }).map(nomeDoGrupo)).toEqual([
      "6_18-controle-gemini-flash-lite",
      "6_18-tela-gemini-flash-lite",
    ]);
    expect(planejar({ grupos: ["controle"] }).length).toBe(6);
    expect(planejar({ ensaio: true }).length).toBe(1);
  });
});

describe("nada é gasto por engano", () => {
  const limpo = { commit: "a".repeat(40), branch: "x", sujo: false };

  it("sem --executar o padrão é só mostrar o plano", () => {
    expect(lerOpcoes([]).executar).toBe(false);
    expect(lerOpcoes(["--executar", "--destino", "/tmp/c"]).executar).toBe(true);
  });

  it("opção desconhecida é erro, não é ignorada", () => {
    expect(() => lerOpcoes(["--executa"])).toThrow(/desconhecida/);
  });

  it("recusa rodar sem destino, sem chave, com destino dentro de results/ ou com código não gravado", () => {
    const tudoCerto = { destino: "/dados/campanha", tetoUSD: 45, permitirSujo: false };
    expect(impedimentos(tudoCerto, { resultsDir, temChave: true, codigo: limpo })).toEqual([]);

    expect(
      impedimentos(
        { ...tudoCerto, destino: null },
        { resultsDir, temChave: true, codigo: limpo }
      )[0]
    ).toMatch(/--destino/);
    expect(
      impedimentos(
        { ...tudoCerto, destino: path.join(resultsDir, "_campanhas") },
        { resultsDir, temChave: true, codigo: limpo }
      )[0]
    ).toMatch(/dentro de results/);
    expect(impedimentos(tudoCerto, { resultsDir, temChave: false, codigo: limpo })[0]).toMatch(
      /chave/
    );
    expect(
      impedimentos({ ...tudoCerto, tetoUSD: 0 }, { resultsDir, temChave: true, codigo: limpo })[0]
    ).toMatch(/teto/);

    const sujo = { ...limpo, sujo: true };
    expect(impedimentos(tudoCerto, { resultsDir, temChave: true, codigo: sujo })[0]).toMatch(
      /não gravada/
    );
    expect(
      impedimentos(
        { ...tudoCerto, permitirSujo: true },
        { resultsDir, temChave: true, codigo: sujo }
      )
    ).toEqual([]);
  });
});

// ── uma campanha fabricada, gravada pelo próprio executor ─────────────────────

const metrica = (value) => ({ value, applicable: true, reason: null });

/** Um problema medido, com as métricas dadas (as demais em 1,00). */
function problema(caso, valores) {
  const metrics = {};
  for (const k of ["q1", "q2", "q3a", "q3aOrdem", "q3b", "q3c", "q4", "q4Especialista"]) {
    metrics[k] = metrica(valores[k] ?? 1);
  }
  return {
    caso,
    estado: "ok",
    metrics,
    metricsIndice: metrics,
    uniaoDeReplicas: { q2: metrica(valores.q2Uniao ?? 1), extras: [] },
    runs: [1, 2, 3].map((replica) => ({
      replica,
      estado: "ok",
      proveniencia: { tracesRecuperadosDeTruncamento: replica === 1 ? 1 : 0 },
    })),
  };
}

/** Grava um grupo fabricado e devolve o caminho do arquivo. */
function gravarGrupo(pasta, { dominio, semTela, q2, q3a, q3aOrdem }) {
  const modelo = {
    id: "gemini-flash-lite",
    label: "Flash Lite",
    model: "google/gemini-2.5-flash-lite",
  };
  const campanha = {
    pacote: null,
    dominio,
    modelo,
    replicas: 3,
    resultados: [
      ...Array.from({ length: 12 }, (_, i) => problema(`p${i}`, { q2, q3a, q3aOrdem })),
      { caso: "sem-erro", estado: "inapto", motivo: "fabricado" },
    ],
  };
  return gravarCampanha(pasta, `${dominio}-${semTela ? "controle" : "tela"}`, {
    escopo: "completa",
    braco: semTela ? "sem-tela" : "com-tela",
    manifesto: {
      dominio,
      modeloPretendido: modelo,
      replicas: 3,
      seed: 42,
      opts: { semTela, comRestricoes: false, semOrcamento: false, comOrcamento: false },
      uso: { chamadas: 108, custoEstimadoUSD: 1.25 },
    },
    agregado: agregarBraco(campanha, { seed: 42 }),
    resultados: campanha.resultados,
  });
}

describe("cada arquivo de campanha diz com que código e com que referência rodou", () => {
  it("versaoDoCodigo devolve o commit de verdade, não um palpite", () => {
    const v = versaoDoCodigo();
    expect(v.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(typeof v.sujo).toBe("boolean");
    expect(v.branch).toBeTruthy();
  });

  it("o manifesto gravado carrega commit, referência da Emenda 6, data e uso", () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "campanha-"));
    try {
      const arq = gravarGrupo(pasta, { dominio: "7_12", semTela: false, q2: 0.5, q3a: 0.5 });
      const m = JSON.parse(fs.readFileSync(arq, "utf8")).manifesto;
      expect(m.codigo.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(m.referencia).toBe("emenda-6");
      expect(Date.parse(m.gravadoEm)).not.toBeNaN();
      expect(m.uso.custoEstimadoUSD).toBe(1.25);
    } finally {
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  });
});

describe("as tabelas do artigo saem dos arquivos, sempre do mesmo jeito", () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "campanha-"));
  gravarGrupo(pasta, { dominio: "7_12", semTela: true, q2: 0.2, q3a: 0.4, q3aOrdem: 0.5 });
  gravarGrupo(pasta, { dominio: "7_12", semTela: false, q2: 0.55, q3a: 0.5, q3aOrdem: 0.7 });
  gravarGrupo(pasta, { dominio: "6_18", semTela: true, q2: 0.4, q3a: 0.3, q3aOrdem: 0.3 });
  gravarGrupo(pasta, { dominio: "6_18", semTela: false, q2: 0.35, q3a: 0.5, q3aOrdem: 0.6 });
  fs.writeFileSync(path.join(pasta, "MANIFESTO.json"), JSON.stringify({ grupos: [] }));
  const linhas = lerPasta(pasta);
  const efeito = efeitoDaTela(linhas);
  fs.rmSync(pasta, { recursive: true, force: true });

  it("lê só arquivo de campanha e identifica pacote, grupo e modelo", () => {
    expect(linhas.map((l) => `${l.pacote} ${l.grupo}`)).toEqual([
      "6.18 controle",
      "6.18 tela",
      "7.12 controle",
      "7.12 tela",
    ]);
    expect(linhas.every((l) => l.modelo === "google/gemini-2.5-flash-lite")).toBe(true);
    expect(linhas.every((l) => l.referencia === "emenda-6" && l.completa)).toBe(true);
  });

  it("traz o Q3a e a medida nova lado a lado, com problemas medidos, inaptos e truncamentos", () => {
    const tela712 = linhas.find((l) => l.pacote === "7.12" && l.grupo === "tela");
    expect(tela712.q3a.m).toBe(50);
    expect(tela712.q3aOrdem.m).toBe(70);
    expect(tela712.q2.m).toBe(55);
    expect(tela712.n).toMatchObject({ total: 13, medidos: 12, inaptos: 1, falhas: 0 });
    expect(tela712.truncamentos).toBe(12);
    expect(tela712.custoEstimadoUSD).toBe(1.25);
  });

  it("pareia tela e controle por pacote e dá a média com e sem o 6.18", () => {
    expect(efeito.pares).toEqual([
      {
        pacote: "6.18",
        modelo: "google/gemini-2.5-flash-lite",
        q2: -5,
        q3a: 20,
        q3aOrdem: 30,
        q3b: 0,
        q4: 0,
      },
      {
        pacote: "7.12",
        modelo: "google/gemini-2.5-flash-lite",
        q2: 35,
        q3a: 10,
        q3aOrdem: 20,
        q3b: 0,
        q4: 0,
      },
    ]);
    expect(efeito.media).toMatchObject({ pacotes: 2, q2: 15, q3aOrdem: 25 });
    expect(efeito.mediaSem618).toMatchObject({ pacotes: 1, q2: 35, q3aOrdem: 20 });
  });

  it("o Markdown tem as duas tabelas, a coluna nova e as duas médias", () => {
    const md = emMarkdown(linhas, efeito);
    expect(md).toContain("Q3a ordem aceita");
    expect(md).toContain("| 7.12 | tela |");
    expect(md).toContain("12/13 (1 inaptos)");
    expect(md).toContain("**média, 2 pacotes** | +15 |");
    expect(md).toContain("**média sem o 6.18, 1 pacotes** | +35 |");
    expect(md).toContain("Referência do especialista: emenda-6.");
  });
});

// ── o laço de execução, de ponta a ponta, com um executor de mentira ──────────

const aqui = path.dirname(fileURLToPath(import.meta.url));
const roteiro = path.resolve(aqui, "../rodar-campanha.mjs");
const falso = path.resolve(aqui, "fixtures/executor-falso.mjs");

/** Roda o roteiro num processo, com o executor falso e pastas temporárias. */
function rodar(base, args, extra = {}) {
  const r = spawnSync(
    process.execPath,
    [roteiro, "--executar", "--permitir-sujo", "--destino", path.join(base, "destino"), ...args],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        OPENROUTER_API_KEY: "chave-ficticia-de-teste",
        STI_CAMPANHA_EXECUTOR: falso,
        STI_CAMPANHA_RESULTS_DIR: path.join(base, "trabalho"),
        ...extra,
      },
    }
  );
  return { codigo: r.status, saida: `${r.stdout}\n${r.stderr}` };
}
const lista = (pasta) => (fs.existsSync(pasta) ? fs.readdirSync(pasta).sort() : []);

describe("o roteiro guarda cada grupo, não sobrescreve, retoma e respeita o teto", () => {
  it("roda os dois grupos de um pacote e guarda cada um com hash e versão no manifesto", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro-"));
    try {
      const r = rodar(base, ["--so", "7_12"]);
      expect(r.codigo, r.saida).toBe(0);
      const destino = path.join(base, "destino");
      expect(lista(destino)).toEqual([
        "7_12-controle-gemini-flash-lite.json",
        "7_12-tela-gemini-flash-lite.json",
        "MANIFESTO.json",
        "logs",
      ]);
      expect(lista(path.join(destino, "logs")).length).toBe(2);
      const m = JSON.parse(fs.readFileSync(path.join(destino, "MANIFESTO.json"), "utf8"));
      expect(m.grupos.map((g) => g.nome)).toEqual([
        "7_12-controle-gemini-flash-lite",
        "7_12-tela-gemini-flash-lite",
      ]);
      expect(m.terminadaEm).toBeTruthy();
      for (const g of m.grupos) {
        const bytes = fs.readFileSync(path.join(destino, g.arquivo));
        expect(g.sha256).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
        expect(g.codigo.commit).toBe("f".repeat(40));
        expect(g.referencia).toBe("emenda-6");
        expect(g.custoEstimadoUSD).toBe(1);
      }
      // o controle guardou o arquivo do controle, não o da tela
      const controle = JSON.parse(
        fs.readFileSync(path.join(destino, "7_12-controle-gemini-flash-lite.json"), "utf8")
      );
      expect(controle.manifesto.opts.semTela).toBe(true);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("não escreve por cima de resultado que já está no destino, e com --retomar pula o que está feito", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro-"));
    try {
      expect(rodar(base, ["--so", "7_12", "--grupos", "controle"]).codigo).toBe(0);
      const arq = path.join(base, "destino", "7_12-controle-gemini-flash-lite.json");
      const antes = fs.readFileSync(arq, "utf8");

      const deNovo = rodar(base, ["--so", "7_12"], { FALSO_CUSTO: "9" });
      expect(deNovo.codigo).toBe(1);
      expect(deNovo.saida).toMatch(/já existe/);
      expect(fs.readFileSync(arq, "utf8")).toBe(antes);

      const retomada = rodar(base, ["--so", "7_12", "--retomar"]);
      expect(retomada.codigo, retomada.saida).toBe(0);
      expect(retomada.saida).toMatch(/pulando/);
      expect(fs.readFileSync(arq, "utf8")).toBe(antes);
      const m = JSON.parse(fs.readFileSync(path.join(base, "destino", "MANIFESTO.json"), "utf8"));
      expect(m.grupos.length).toBe(2);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("para antes do próximo grupo quando o custo estimado acumulado chega ao teto", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro-"));
    try {
      const r = rodar(base, ["--so", "7_12", "--teto-usd", "2"], { FALSO_CUSTO: "3" });
      expect(r.codigo).toBe(1);
      expect(r.saida).toMatch(/teto/);
      expect(lista(path.join(base, "destino")).filter((f) => f.startsWith("7_12"))).toEqual([
        "7_12-controle-gemini-flash-lite.json",
      ]);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("se um grupo falha, para ali, não guarda nada dele e diz onde está o log", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro-"));
    try {
      const r = rodar(base, ["--so", "7_12"], { FALSO_FALHA: "7_12" });
      expect(r.codigo).toBe(1);
      expect(r.saida).toMatch(/não terminou/);
      expect(
        lista(path.join(base, "destino")).filter(
          (f) => f.endsWith(".json") && f !== "MANIFESTO.json"
        )
      ).toEqual([]);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("o ensaio roda um grupo só e guarda numa pasta à parte", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "roteiro-"));
    try {
      const r = rodar(base, ["--ensaio"]);
      expect(r.codigo, r.saida).toBe(0);
      expect(lista(path.join(base, "destino"))).toEqual(["ensaio"]);
      expect(
        lista(path.join(base, "destino", "ensaio")).filter((f) => f.endsWith(".json"))
      ).toEqual(["6_17-controle-gemini-flash-lite.json", "MANIFESTO.json"]);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});
