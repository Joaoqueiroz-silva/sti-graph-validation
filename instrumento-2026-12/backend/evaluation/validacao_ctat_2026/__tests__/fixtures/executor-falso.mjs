#!/usr/bin/env node
/**
 * executor-falso.mjs — substituto do run-benchmark.mjs para o teste do roteiro.
 *
 * Recebe os mesmos argumentos, não chama modelo nenhum, e grava um arquivo de
 * campanha mínimo no mesmo caminho em que o executor de verdade gravaria.
 * `FALSO_FALHA=<pacote>` faz aquele pacote terminar com erro, `FALSO_FALHA_MODELO`
 * faz o mesmo para um modelo; `FALSO_CUSTO` é o custo estimado que cada grupo
 * declara.
 */
import fs from "node:fs";
import path from "node:path";

const a = process.argv.slice(2);
const valor = (nome) => a[a.indexOf(nome) + 1];
const dominio = valor("--domain");
const modelo = valor("--model");
const semTela = a.includes("--sem-tela");
const amostra = a.includes("--amostra") ? valor("--amostra") : null;

console.log(`executor falso: ${dominio} ${modelo}${semTela ? " --sem-tela" : ""}`);
if (process.env.FALSO_FALHA === dominio || process.env.FALSO_FALHA_MODELO === modelo) {
  console.error("executor falso: falha pedida");
  process.exit(1);
}

const dir = path.join(process.env.STI_CAMPANHA_RESULTS_DIR, dominio, modelo);
fs.mkdirSync(dir, { recursive: true });
const nome = `${amostra ? `parcial-amostra-${amostra}` : "campanha"}${semTela ? "--sem-tela" : ""}.json`;
fs.writeFileSync(
  path.join(dir, nome),
  JSON.stringify({
    escopo: amostra ? "parcial" : "completa",
    braco: semTela ? "sem-tela" : "com-tela",
    manifesto: {
      dominio,
      modeloPretendido: { id: modelo, model: modelo },
      replicas: Number(valor("--replicas")),
      argumentos: a,
      opts: { semTela },
      referencia: "emenda-6",
      codigo: { commit: "f".repeat(40), branch: "teste", sujo: false },
      uso: {
        chamadas: 3,
        custoEstimadoUSD: Number(process.env.FALSO_CUSTO || 1),
        porModelo: { [modelo]: { calls: 3, costUSD: Number(process.env.FALSO_CUSTO || 1) } },
      },
    },
    agregado: { n: { total: 1, medidos: 1, inaptos: 0, falhas: 0 }, metricas: {} },
    resultados: [],
  })
);
