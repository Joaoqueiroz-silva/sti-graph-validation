/**
 * Configurações do Experimento de Validação CTAT × EducaOFF (2026)
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const EXPERIMENT_CONFIG = {
  name: "validacao_ctat_educaoff_2026",

  // ──────────────────────────────────────────────────────────────────────
  // Domínios instalados: os 9 pacotes do MathTutor (CMU) que passaram nas
  // quatro portas de aceitação da auditoria de 21/08/2026. Cada pasta tem
  // README.md com a ficha completa; o índice está em PACOTES.md.
  //
  // Os outros 45 pacotes ficaram FORA de propósito (20 exigem adaptação do
  // parser, 25 não têm ramo de erro no grafo do especialista). Catálogo e
  // comando de importação em _pacotes_nao_instalados/README.md; dados no
  // espelho local /root/ctat-pacotes-mathtutor/.
  // ──────────────────────────────────────────────────────────────────────
  domains: {
    "6_17": {
      id: "6_17",
      name: "Identificação de frações na reta numérica (MathTutor 6.17)",
      dir: path.resolve(__dirname, "./dominio_01_fracoes_reta_6_17"),
      discipline: "Matemática",
      topic: "Frações na reta numérica",
      totalProblems: 24,
      tier: "pronto",
      rDistinctMean: 3.5, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: true, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "6_21": {
      id: "6_21",
      name: "Frações, decimais e porcentagens II (MathTutor 6.21)",
      dir: path.resolve(__dirname, "./dominio_02_fracoes_decimais_percentuais_ii_6_21"),
      discipline: "Matemática",
      topic: "Conversão entre frações, decimais e porcentagens",
      totalProblems: 11,
      tier: "pronto",
      rDistinctMean: 5.5, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: false, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "8_11": {
      id: "8_11",
      name: "Revisão de porcentagens (MathTutor 8.11)",
      dir: path.resolve(__dirname, "./dominio_03_revisao_percentuais_8_11"),
      discipline: "Matemática",
      topic: "Porcentagens (revisão)",
      totalProblems: 17,
      tier: "pronto",
      rDistinctMean: 5.2, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: false, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "6_05": {
      id: "6_05",
      name: "Frações, decimais e porcentagens I (MathTutor 6.05)",
      dir: path.resolve(__dirname, "./dominio_04_fracoes_decimais_percentuais_i_6_05"),
      discipline: "Matemática",
      topic: "Conversão entre frações, decimais e porcentagens",
      totalProblems: 8,
      tier: "pronto",
      rDistinctMean: 5, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: false, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "8_12": {
      id: "8_12",
      name: "Fatores, escala e porcentagens (MathTutor 8.12)",
      dir: path.resolve(__dirname, "./dominio_05_fatores_escala_percentuais_8_12"),
      discipline: "Matemática",
      topic: "Fatores de escala e porcentagens",
      totalProblems: 19,
      tier: "pronto",
      rDistinctMean: 4.4, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: true, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "7_15": {
      id: "7_15",
      name: "Raciocínio proporcional (MathTutor 7.15)",
      dir: path.resolve(__dirname, "./dominio_06_raciocinio_proporcional_7_15"),
      discipline: "Matemática",
      topic: "Raciocínio proporcional",
      totalProblems: 11,
      tier: "pronto",
      rDistinctMean: 3.9, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: true, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "6_27": {
      id: "6_27",
      name: "Fatores e escala (MathTutor 6.27)",
      dir: path.resolve(__dirname, "./dominio_07_fatores_escala_6_27"),
      discipline: "Matemática",
      topic: "Fatores e escala",
      totalProblems: 16,
      tier: "pronto",
      rDistinctMean: 3, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: true, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "7_12": {
      id: "7_12",
      name: "Fatores de conversão (MathTutor 7.12)",
      dir: path.resolve(__dirname, "./dominio_08_fatores_conversao_7_12"),
      discipline: "Matemática",
      topic: "Fatores de conversão de unidades",
      totalProblems: 18,
      tier: "pronto",
      rDistinctMean: 3, // denominador real do Q2 (erros conceituais distintos/problema)
      feedbackEspecifico: true, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
    "6_18": {
      id: "6_18",
      name: "Frações equivalentes (MathTutor 6.18)",
      dir: path.resolve(__dirname, "./dominio_09_fracoes_equivalentes_6_18"),
      discipline: "Matemática",
      topic: "Frações equivalentes",
      totalProblems: 20,
      tier: "pronto",
      // 2026-12-12 (Emenda 6): eram 2,5 quando a referência somava as duas
      // variantes de cada arquivo. Com o ramo aplicável, os dez problemas da
      // variante `tf` têm 2 erros conceituais distintos cada, e os dez da `1frac`
      // ficam INAPTOS (o único erro catalogado age na reta que a tela esconde).
      rDistinctMean: 2.0, // denominador real do Q2 (erros conceituais distintos/problema apto)
      feedbackEspecifico: true, // false = remediação do especialista é template; serve p/ cobertura, não p/ comparar feedback
    },
  },

  defaultDomain: "6_17",
  casesDir: path.resolve(__dirname, "./dominio_01_fracoes_reta_6_17"),
  resultsDir: path.resolve(__dirname, "./results"),

  // Modelos para responder RQ2 (executados isoladamente, nunca em média mista)
  models: [
    {
      id: "gemini-flash-lite",
      label: "Gemini 2.5/3.1 Flash Lite",
      provider: "openrouter",
      model: "google/gemini-2.5-flash-lite",
    },
    {
      id: "qwen-3-max",
      label: "Qwen 3 Max",
      provider: "openrouter",
      model: "qwen/qwen3-max",
    },
    {
      id: "gemini-3.5-flash",
      label: "Gemini 3.5 Flash",
      provider: "openrouter",
      model: "google/gemini-3.5-flash",
    },

    // ── 2026-12-12 (Emenda 7): modelos da comparação entre equivalentes ──────
    //
    // Escolhidos ANTES de qualquer execução, pelo catálogo público da OpenRouter
    // de 12/12/2026 (preço por milhão de tokens e índice de capacidade da
    // Artificial Analysis, como o catálogo os traz). `preco` e `indiceAA` ficam
    // aqui para o arquivo de campanha registrar com o que a escolha foi feita, e
    // para um teste cobrar que a tabela de custo tem o preço exato de cada um.
    //
    // `raciocinio`: nível de raciocínio pedido ao provedor. Sem fixar, cada
    // modelo usa o padrão do fabricante (médio no Luna e no Haiku, alto no Qwen4
    // e no Opus), e a comparação mediria o padrão de cada fabricante, não o
    // modelo. "low" é o único nível que os cinco modelos com raciocínio aceitam
    // (Opus e Neon não deixam desligar). O Gemma 4 não tem raciocínio.
    //
    // `aceitaTemperatura: false`: o provedor não aceita o parâmetro para este
    // modelo, então ele não é enviado. A temperatura dos agentes (0,2 / 0,7 /
    // 0,4) só vale para os modelos que a aceitam. É um limite declarado na
    // Emenda 7: não há como igualar isso entre todos.
    //
    // `tempoLimiteMs`: tempo limite de cada chamada. No ensaio de 12/12 o agente
    // 3b passou dos 150 s da produção com Opus, Neon e Qwen4, caiu no modelo
    // reserva e a réplica foi descartada. Um tempo limite que morde mede o tempo
    // limite, não o modelo: dez minutos para todos.
    {
      id: "gpt-6-luna",
      label: "GPT-6 Luna",
      provider: "openrouter",
      model: "openai/gpt-6-luna",
      faixa: "pequeno",
      raciocinio: "low",
      aceitaTemperatura: false,
      tempoLimiteMs: 600000,
      indiceAA: 28,
      preco: { entrada: 0.1, saida: 0.5 },
    },
    // 2026-12-12 (E7.10): os três modelos Claude são chamados DIRETO na
    // Anthropic (provider "anthropic", id da API), e não pela OpenRouter. É o
    // mesmo modelo e o mesmo preço; muda o saldo que paga e some a dúvida sobre
    // qual servidor respondeu.
    {
      id: "claude-haiku-5.5",
      label: "Claude Haiku 5.5",
      provider: "anthropic",
      model: "claude-haiku-5-5",
      faixa: "pequeno",
      raciocinio: "low",
      aceitaTemperatura: false,
      tempoLimiteMs: 600000,
      indiceAA: 37,
      preco: { entrada: 0.1, saida: 0.5 },
    },
    {
      id: "qwen4-35b",
      label: "Qwen4 35B (aberto)",
      provider: "openrouter",
      model: "qwen/qwen4-35b-a3b",
      faixa: "pequeno",
      raciocinio: "low",
      aceitaTemperatura: true,
      tempoLimiteMs: 600000,
      indiceAA: 25,
      preco: { entrada: 0.024, saida: 0.144 },
    },
    {
      id: "gemma-4-26b",
      label: "Gemma 4 26B (aberto)",
      provider: "openrouter",
      model: "google/gemma-4-26b-a4b-it",
      faixa: "pequeno",
      raciocinio: null,
      aceitaTemperatura: true,
      tempoLimiteMs: 600000,
      indiceAA: 4,
      preco: { entrada: 0.0675, saida: 0.2025 },
    },
    {
      id: "claude-opus-5.5",
      label: "Claude Opus 5.5",
      provider: "anthropic",
      model: "claude-opus-5-5",
      faixa: "topo",
      raciocinio: "low",
      aceitaTemperatura: false,
      tempoLimiteMs: 600000,
      indiceAA: 59,
      preco: { entrada: 4, saida: 20 },
    },
    // O Sonnet entra como degrau do meio da escada da Anthropic (Haiku, Sonnet,
    // Opus). Não tem par de outro laboratório nesta rodada.
    {
      id: "claude-sonnet-5.5",
      label: "Claude Sonnet 5.5",
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      faixa: "topo",
      raciocinio: "low",
      aceitaTemperatura: false,
      tempoLimiteMs: 600000,
      indiceAA: 55,
      preco: { entrada: 2, saida: 10 },
    },
    {
      id: "gemini-4-neon",
      label: "Gemini 4 Neon",
      provider: "openrouter",
      model: "google/gemini-4-neon",
      faixa: "topo",
      raciocinio: "low",
      aceitaTemperatura: true,
      tempoLimiteMs: 600000,
      indiceAA: 62,
      preco: { entrada: 3, saida: 15 },
    },
  ],

  // Juiz cego para Q5 (Riqueza vs Ruído) - Família diferente dos geradores
  //
  // 2026-12-12: o que este bloco DECLARA e o que o juiz USA não eram a mesma
  // coisa. O juiz roda com a configuração do agente `agent9_review`
  // (src/judge.js), que desde 10/06 é `z-ai/glm-4.5` pela OpenRouter, e não pela
  // Z.ai direta. O modelo é o mesmo; o provedor declarado aqui estava defasado, e
  // é este bloco que vai para o manifesto de cada campanha.
  judge: {
    id: "glm-4.5-judge",
    provider: "openrouter",
    model: "z-ai/glm-4.5",
    preco: { entrada: 0.6, saida: 2.2 },
    // 2026-12-12 (E7.9): veredito sem raciocínio, com saída curta e um minuto de
    // tempo limite. Ver `configDoJuiz` em src/judge.js.
    raciocinio: false,
    maxTokens: 2000,
    tempoLimiteMs: 60000,
  },

  // ── Inferência ────────────────────────────────────────────────────────────
  // δ é deliberadamente NULO. O pré-registro (§6 e Emenda 1.2) diz que a margem
  // sai da banda humano-humano e que 0,10 é placeholder de smoke test. Fixar
  // 0,10 como margem oficial, contra um teto de 1,0, equivale a exigir 90% de
  // recall — e as campanhas anteriores mediram 0,24 a 0,38, ou seja, o veredito
  // estaria decidido antes de rodar. Enquanto não houver um segundo especialista
  // no CTAT, o executor RECUSA emitir veredito e reporta o descritivo.
  stats: {
    alpha: 0.05,
    seed: 42,
    bootstrapIterations: 10000,
    marginDelta: null,
    icUnilateral: true,
    correcaoMultipla: "holm",
  },
};
