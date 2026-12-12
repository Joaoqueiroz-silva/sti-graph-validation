/**
 * agents3-students.js - Student Simulators (Agents 3a/3b/3c).
 * Extraido de pipeline-v8.js em 2026-04-22, preservado byte-a-byte.
 */

import { createLLM, callLLM, extractJson, getAgentConfig } from "../pipeline-core.js";
import { misconceptionsFor } from "../misconceptions-db.js";
// 2026-07-18 (diagnóstico autossuficiente): o 3b passa a emitir stepDiagnostics
// (buggy rules por passo, modelo CTAT) e a normalização vive no módulo puro
// compartilhado — entradas malformadas/genéricas são descartadas AQUI, para que
// o pipeline (que extrai o catálogo de atRiskTrace) nunca veja lixo.
import { normalizeStepDiagnostics } from "../diagnostics/step-error-catalog.js";
import { descreverBlueprint } from "./agent0b-interface-blueprint.js";

/**
 * Bloco da TELA no prompt dos agentes-aluno.
 *
 * 2026-08-22 (interface-first): antes disto, os três agentes autoravam sem saber
 * em que campos o aluno agiria — o componente de cada passo só era escolhido seis
 * nós depois. Era o inverso do CTAT, onde o autor monta a tela e só então
 * demonstra sobre ela. Medido na validação: o robô previa ZERO erros de escolha
 * em menu, que são 31% do catálogo do especialista no pacote 8.12.
 *
 * Quando não há blueprint (flag desligada, ou o nó falhou), devolve string vazia
 * e os prompts ficam byte a byte como eram.
 */
/**
 * ORÇAMENTO DE SAÍDA — pedido de concisão na ESCRITURAÇÃO do trace.
 *
 * Mora fora de `blocoDaTela` de propósito. Enquanto estava dentro, ligar a tela
 * ligava o orçamento junto, e a campanha de 22/08 comparou um braço com DUAS
 * intervenções contra um braço com nenhuma — atribuindo à inversão de ordem um
 * ganho que era metade dela e metade da compressão de saída. Separado, o 2x2 fecha:
 * tela sim/não vezes orçamento sim/não.
 *
 * Por que ele existe: com a tela do 8.12 (25 campos) as respostas passaram de ~4
 * mil para 40-60 mil caracteres e batiam no teto de tokens, e o trace chegava
 * cortado. A causa é a PROSA por passo, `thinking` livre multiplicado por 25.
 * `thinking` não é lido por ninguém a jusante, só aparece nos exemplos dos prompts.
 *
 * O que ele NÃO deve cortar é o texto que o aluno lê. A primeira versão dizia só
 * "seja breve" e o modelo generalizou para o feedback e as dicas, que é o produto
 * pedagógico medido por Q4 e Q3c.
 *
 * @param {number} nCampos  tamanho da tela; 0 quando não há tela
 * @param {{semOrcamentoDeSaida?: boolean, forcarOrcamento?: boolean}} state
 */
export function orcamentoDeSaida(state, nCampos) {
  if (state?.semOrcamentoDeSaida) return "";
  const n = Number(nCampos) || 0;
  // `forcarOrcamento` existe para a célula SEM tela e COM orçamento do 2x2, que
  // de outro modo é inatingível. Não é para uso em produção.
  const liga = n >= 8 || state?.forcarOrcamento === true;
  if (!liga) return "";
  const quantos = n >= 8 ? `são ${n} campos` : "a tarefa tem muitos passos";
  const repeticao = n >= 8 ? `repetida ${n} vezes` : "repetida em todo passo";
  return `
ORÇAMENTO DE SAÍDA: ${quantos}. Corte a ESCRITURAÇÃO, nunca o ENSINO.
- CORTE: omita o campo "thinking" em todo passo, e mantenha "action" em no máximo 8 palavras. São anotações de bastidor; ninguém as lê depois.
- NÃO CORTE: o texto que EXPLICA o erro ao aluno e o texto das dicas continuam completos e específicos, do tamanho que precisarem. É esse texto que o aluno lê quando erra, e encurtá-lo é piorar o tutor, não economizar.
O que estoura o limite é a anotação ${repeticao}, não a explicação de um erro.`;
}

/**
 * O que vai no prompt do agente-aluno sobre a tela e sobre o orçamento.
 *
 * Existe para que as duas manipulações sejam INDEPENDENTES. Com tela, o orçamento
 * já viaja dentro do bloco; sem tela, ele ainda pode ser ligado sozinho — que é a
 * quarta célula do 2x2 e a única forma de separar o efeito da ORDEM do efeito da
 * COMPRESSÃO DE SAÍDA. Sem essa separação, a campanha de 22/08 atribuiu à inversão
 * de ordem um ganho que era metade dela e metade do orçamento.
 */
export function instrucoesDeTela(state, papel) {
  // 2026-08-27: BLOCO DE RESTRIÇÕES (orientação acadêmica de 26/08).
  //
  // Quando `state.restricoesDeTela` existe, o agente recebe uma descrição
  // ESTRUTURAL da interface em vez da lista simples de campos: o tipo de dado
  // que cada campo aceita, as opções de um campo fechado, a faixa quando a tela
  // a declara, o agrupamento, e a ordem de preenchimento em ETAPAS.
  //
  // A hipótese que isso testa: um agente cego autora melhor se a descrição da
  // tela for boa o bastante para substituir o enxergar. Ele não diz nada sobre
  // COMO resolver: método, valores e número de passos continuam sendo decisão
  // do agente.
  //
  // Fica atrás de um campo de estado, e não substitui o caminho antigo, porque
  // a linha de base da campanha de 24/08 está congelada e a comparação entre
  // braços exige que o braço antigo continue byte a byte como era.
  if (state?.restricoesDeTela?.campos?.length) {
    const bloco = blocoDeRestricoes(state, papel);
    if (bloco) return bloco;
  }
  const bloco = blocoDaTela(state, papel);
  if (bloco) return bloco;
  return orcamentoDeSaida(state, 0);
}

/**
 * Monta o bloco de prompt a partir do modelo de restrições da tela.
 *
 * O modelo vem de `evaluation/validacao_ctat_2026/src/restricoes-de-tela.js`,
 * que o extrai do HTML da interface do aluno. Aqui só há formatação e as duas
 * regras que dependem do papel do agente.
 *
 * @param {object} state  precisa de `state.restricoesDeTela`
 * @param {"caminho"|"erro"|"dica"} papel
 */
export function blocoDeRestricoes(state, papel) {
  const m = state.restricoesDeTela;
  const campos = m?.campos || [];
  if (!campos.length) return "";

  const fechados = campos.filter((c) => c.restricoes?.opcoes?.length);
  const etapas = m.ordemDePreenchimento?.niveis || [];

  const L = [];
  L.push("");
  L.push("=== RESTRIÇÕES DA TELA (autore SOBRE ela) ===");
  L.push(
    `A tela do aluno tem ${campos.length} campo(s) preenchíveis. Abaixo, o que cada um aceita ` +
      `e em que ordem a tela permite preenchê-los.`
  );

  const blocos = (m.grupos || []).filter((g) => (g.campos || []).length > 1);
  if (blocos.length > 1) {
    const rot = new Map(blocos.map((g) => [g.id, g.rotulo || g.id]));
    L.push("");
    L.push(`ORGANIZAÇÃO: ${blocos.length} bloco(s) na tela.`);
    for (const g of blocos) {
      const iso = g.isomorfoA?.length
        ? `  (mesma estrutura de: ${g.isomorfoA.map((k) => rot.get(k) || k).join(", ")})`
        : "";
      L.push(`  ${g.rotulo || g.id}: ${g.campos.length} campo(s)${iso}`);
    }
  }

  L.push("");
  L.push("CAMPOS E O QUE CADA UM ACEITA:");
  for (const c of campos) {
    const r = c.restricoes || {};
    const p = [`${String(c.ordemNoDocumento).padStart(2)}. "${c.chave}"`];
    if (r.opcoes?.length) p.push(`ESCOLHA FECHADA: ${r.opcoes.join(" | ")}`);
    else {
      p.push(`aceita ${r.tipo}`);
      if (r.formato) p.push(r.formato);
    }
    // A faixa já viaja dentro de `formato` quando a tela a declara.
    if ((r.minimo != null || r.maximo != null) && !/\d\s*a\s*\d/.test(r.formato || "")) {
      p.push(`faixa: ${r.minimo ?? "?"} a ${r.maximo ?? "?"}`);
    }
    if (c.papel) p.push(c.papel);
    L.push(`  ${p.join("  ·  ")}`);
  }

  if (fechados.length) {
    L.push("");
    L.push(
      papel === "erro"
        ? `Nos ${fechados.length} campo(s) de ESCOLHA FECHADA, escolher a opção errada É UM ERRO ` +
            `CONCEITUAL de verdade, tão diagnóstico quanto errar uma conta, e deve entrar no ` +
            `catálogo com a opção errada exata como wrongAnswer.`
        : `Nos ${fechados.length} campo(s) de ESCOLHA FECHADA a ação do aluno é ESCOLHER uma das ` +
            `opções; o valor do passo é a opção exata, nunca uma descrição dela.`
    );
  }

  // 2026-08-27: COBERTURA DOS CAMPOS.
  //
  // A primeira versão deste bloco tinha só a regra de sequência, e o efeito foi
  // medido no mesmo dia: no "office picnic" do 8.12 o agente devolveu 8 passos
  // onde a tela tem 25 campos, contra os 25 que o bloco antigo produzia. A regra
  // de ordem diz em que sequência preencher; não diz que é para preencher.
  //
  // O escape é literal e justificado, porque tela grande às vezes serve a mais de
  // um problema: o 7.15 tem 66 campos e nenhum problema usa todos.
  if (papel === "caminho") {
    L.push("");
    L.push(
      `REGRA FORTE DA COBERTURA: um passo por campo. O esperado é que este problema use TODOS ` +
        `os ${campos.length} campos, ou seja ${campos.length} passos. Só deixe um campo de fora se ` +
        `este problema realmente não o usa; mesmo nesse caso, não junte dois campos num passo só ` +
        `nem invente passo que não corresponda a campo nenhum.`
    );
    L.push(
      `Exemplo de passo bem formado: { "step": 1, "action": "preencher ${campos[0].chave}", "result": "<o valor atômico>" }.`
    );
  }

  if (etapas.length > 1) {
    L.push("");
    L.push(`ORDEM DE PREENCHIMENTO que a tela impõe (${etapas.length} etapas):`);
    etapas.forEach((n, i) => L.push(`  ETAPA ${i + 1}: ${n.join(", ")}`));
    L.push("");
    L.push(
      "REGRA FORTE DA SEQUÊNCIA: percorra as ETAPAS na ordem acima. Nenhum passo de uma etapa " +
        "pode aparecer antes de todos os passos das etapas anteriores. Dentro da MESMA etapa a " +
        "ordem é livre, porque a tela não impõe nenhuma."
    );
    if (m.ordemDePreenchimento?.estrategia === "tabindex") {
      L.push("Esta sequência é a ordem de tabulação declarada no HTML da tela, não uma sugestão.");
    }
    if (papel === "erro" || papel === "dica") {
      L.push(
        `REGRA FORTE DA ANCORAGEM: o número do passo é a posição do campo na sequência de etapas ` +
          `acima, de 1 a ${etapas.flat().length}. Não invente decomposição própria e não numere por ` +
          `etapa de raciocínio. Cubra também os campos das ÚLTIMAS etapas, não só os das primeiras.`
      );
    }
  }

  L.push("");
  L.push(
    "REGRA FORTE DO TIPO: o valor de um passo tem que CABER no tipo declarado acima. Campo de " +
      "escolha fechada recebe a opção exata. Campo numérico recebe o número já calculado, com os " +
      'números deste enunciado, nunca a conta escrita ("84/175*100" errado, "48" certo) nem uma frase.'
  );
  L.push(
    "O que a tela NÃO diz, e você decide: o método de resolução, quais valores entram em cada " +
      "campo, e quantos passos o problema tem. Estas restrições dizem formato e sequência, não solução."
  );

  return L.join("\n") + "\n" + orcamentoDeSaida(state, campos.length);
}

export function blocoDaTela(state, papel) {
  const blueprint = state.interfaceBlueprint;
  const desc = descreverBlueprint(blueprint);
  if (!desc) return "";
  const fechados = (blueprint.campos || []).filter((c) => c.escolhaFechada && c.opcoes);
  const sobreEscolha = fechados.length
    ? `\nCampos de ESCOLHA FECHADA: ${fechados.map((c) => `"${c.id}" (${c.opcoes.join("/")})`).join(", ")}. ` +
      (papel === "erro"
        ? "Escolher a opção errada nesses campos É UM ERRO CONCEITUAL de verdade, tão diagnóstico quanto errar uma conta, e deve entrar no catálogo com a opção errada exata como wrongAnswer."
        : "A ação do aluno nesses campos é ESCOLHER uma das opções; o valor do passo é a opção exata, não uma descrição dela.")
    : "";
  // REGRA FORTE com exemplo (gotcha 4 do CLAUDE.md: compliance de prompt é
  // estocástica). O 3a precisa devolver UM passo por campo, na ordem: é assim que
  // a numeração dele casa com a tela, e é o que faz o erro do 3b pousar no campo
  // em que ele existe.
  const n = blueprint.campos.length;
  const primeiro = blueprint.campos[0].id;
  const orcamento = orcamentoDeSaida(state, n);
  // 2026-08-23: havia aqui um TETO de 20 campos. Acima dele a regra LARGAVA o
  // número e dizia "a tela tem N campos porque serve a vários problemas". O
  // motivo era bom (o pacote 7.15 do CTAT tem 55 campos e nem todo campo é usado
  // em todo problema; pedido impossível derruba a compliance do resto do prompt),
  // mas o efeito foi o oposto do pretendido: a tela do 8.12 tem 25 campos, cai
  // acima do teto, e a REGRA FORTE nunca foi emitida no domínio que estávamos
  // medindo. Resultado medido: o robô preenche 13,4 dos 25 campos (53,5%)
  // enquanto o especialista preenche 25/25, e a frase sobre "serve a vários
  // problemas" convidava a deixar campo de fora — no 8.12 ela é simplesmente
  // falsa.
  //
  // A saída não é largar o número, é dar o número COM ESCAPE: a contagem vira a
  // expectativa padrão e a exceção fica explícita e justificada. Assim o 7.15
  // continua podendo usar menos campos sem que o prompt peça o impossível.
  // 2026-08-23: o 3b e o 3c NUNCA receberam o caminho do 3a — os três rodam em
  // paralelo, cada um inventando a própria decomposição, e depois os índices de
  // passo do 3b são casados contra os passos do 3a. Medido nas cinco campanhas:
  // o 3a produz 8,3 a 13,4 passos e o maior índice que o 3b usa fica em 5,0 a
  // 13,7. No controle e nos dois braços do 6.17 o 3b pensa em CINCO passos
  // enquanto o 3a produz sete ou oito, então a cauda do caminho nunca recebe
  // erro; no braço com tela, 18,2% dos erros apontam para depois do fim e são
  // grampeados. É a causa mecânica do "erro ancorado cedo demais" que apareceu em
  // 24 de 24 problemas.
  //
  // Quando existe tela, a correção é determinística e não custa latência: os três
  // agentes veem a MESMA lista numerada de campos, então o índice do passo passa a
  // ser o número do campo, e não uma decomposição que cada um inventa por conta.
  // É também a semântica do CTAT, onde a Selection de cada aresta é o id de um
  // campo da interface. Sem tela o problema continua aberto (exigiria serializar
  // 3a antes de 3b).
  const indiceEhCampo =
    papel === "erro" || papel === "dica"
      ? `

REGRA FORTE DA ANCORAGEM: o número do passo é o NÚMERO DO CAMPO na lista acima. Passo 1 = campo "${primeiro}", passo 2 = o segundo campo, e assim por diante, até ${n}. Não invente uma decomposição própria e não numere por etapa de raciocínio: se o ${papel === "erro" ? "erro" : "ponto de hesitação"} acontece no campo ${n}, o passo é ${n}. Cubra os campos do FIM da tela também, não só os primeiros.`
      : "";
  const umPassoPorCampo =
    papel === "caminho"
      ? `

REGRA FORTE: um passo por campo, NA ORDEM ACIMA. Passo 1 = campo "${primeiro}", e assim por diante. O esperado é que este problema use TODOS os ${n} campos, ou seja ${n} passos. Só deixe um campo de fora se este problema realmente não o usa (uma tela grande às vezes serve a mais de um problema); mesmo nesse caso, não reordene nem junte os que usar. Não junte dois campos num passo só nem invente passo que não corresponda a campo nenhum.
Exemplo de passo bem formado: { "step": 1, "action": "preencher ${primeiro}", "result": "<o valor atômico>" }.`
      : "";
  // 2026-08-23 (diagnóstico Q3a): o bloco da tela consertava 100% do FORMATO e
  // 0% da ARITMÉTICA. Medido no corpus CTAT 8.12, dar a tela derrubou o acerto
  // dos valores calculados de 84,7% para 35,1% (pareado por caso, 12/19 pioram,
  // p=0,0034), porque "valor atômico" é satisfeito por qualquer número — e o mais
  // barato de escrever é um que já está no enunciado. A regra do valor é a metade
  // em prosa; a rede determinística é `resolverReceita` em shared/answer-shape.js.
  const regraDoValor =
    papel === "caminho"
      ? `

REGRA FORTE DO VALOR: o valor de um passo é o que aquele campo CONTÉM quando o problema está resolvido corretamente. Campo que pede um resultado leva o RESULTADO já calculado, com os números deste enunciado: faça a conta e escreva o número. Escrever a conta em vez do resultado está errado ("84/175*100" errado, "48" certo). E não repita um número do enunciado num campo que pede resultado só porque é mais fácil de escrever — se o campo pede algo derivado, derive.`
      : "";
  return `

=== A TELA (autore SOBRE ela) ===
${desc}${sobreEscolha}

Cada campo é um passo. O valor de um passo é o que o aluno DIGITA OU ESCOLHE naquele campo — um valor atômico, nunca uma frase descrevendo a ação.${umPassoPorCampo}${indiceEhCampo}${regraDoValor}${orcamento}`;
}
// 2026-07-19 (emenda exploratória — completude conceitual ~0.54 na campanha
// n=72): o 3b recebe um CHECKLIST de classes de erro da literatura para
// eliciação (perguntas socráticas, nunca respostas concretas — anti-leakage na
// docstring de error-taxonomy.js). O checklist AMPLIA a produção, nunca limita.
import { taxonomyChecklistBlock } from "../diagnostics/error-taxonomy.js";
import { logger } from "../../lib/logger.js";
import { medirValoresDePasso, resolverReceita } from "../../shared/answer-shape.js";

/**
 * Rede determinística embaixo da REGRA FORTE DO VALOR (CLAUDE.md, gotcha 4:
 * regra forte no prompt E enforcement/medição fora dele).
 *
 * Faz duas coisas e nada mais:
 *  - resolve a RECEITA que sobrou ("84 / 175 * 100" vira "48"). Fração e número
 *    solto passam intactos, porque "1/4" É o valor que o aluno digita.
 *  - MEDE o que o modelo produziu ANTES da correção, senão "o agente passou a
 *    calcular" vira opinião: quantos passos vieram como valor, como receita e
 *    como frase.
 */
export function normalizarCaminho(parsed) {
  const vazio = { total: 0, receitas: 0, frases: 0, valores: 0 };
  const sols = parsed?.solutions;
  if (!Array.isArray(sols) || !sols.length) return { trace: parsed, medida: vazio };

  const originais = sols.flatMap((sol) =>
    Array.isArray(sol?.solutionTrace) ? sol.solutionTrace : []
  );
  if (!originais.length) return { trace: parsed, medida: vazio };
  const medida = medirValoresDePasso(originais);

  const solutions = sols.map((sol) => {
    if (!Array.isArray(sol?.solutionTrace)) return sol;
    const copia = {
      ...sol,
      solutionTrace: sol.solutionTrace.map((passo) => ({
        ...passo,
        result: resolverReceita(passo?.result),
      })),
    };
    if (sol.finalAnswer != null) copia.finalAnswer = resolverReceita(sol.finalAnswer);
    return copia;
  });
  return { trace: { ...parsed, solutions }, medida };
}

/**
 * 2026-08-23 (diagnóstico Q3a contra o corpus CTAT): o prompt anterior
 * contradizia a si mesmo. A regra mandava "Use as variaveis genericas
 * ({A},{B},{C}) nos resultados — NAO substitua por numeros concretos", e o
 * exemplo do esquema ensinava `result` como FRASE ("Valores identificados:
 * {A} e {B}") e `finalAnswer` como EXPRESSÃO NÃO AVALIADA ("{A} + {B}"). A
 * palavra "calcular" não aparecia uma vez sequer nos 13.582 caracteres do
 * prompt efetivo.
 *
 * Consequência medida: dar a tela ao agente melhorou o formato e derrubou a
 * aritmética (produtos calculados de 84,7% para 35,1% no domínio 8.12). O
 * exemplo é o que o modelo copia — enquanto ele ensinar "{A} + {B}", nenhuma
 * regra em prosa vence.
 *
 * Exportado para o teste poder afirmar sobre ele; compliance de prompt é
 * estocástica e a regra precisa de trava (CLAUDE.md, gotcha 4).
 */
export const PROMPT_SISTEMA_3A = `Voce e um ALUNO AVANCADO simulado resolvendo problemas educacionais.
Voce e excepcional: resolve tudo CORRETAMENTE, sem erros, sem hesitacoes.

Seu papel e gerar a TRACE DE SOLUCAO IDEAL — o caminho perfeito que todo aluno deveria seguir.

Para CADA problema fornecido, gere uma trace detalhada mostrando:
1. Cada passo da resolucao com pensamento explicito
2. O Knowledge Component (KC) usado em cada passo
3. O resultado de cada passo
4. Tempo estimado (em segundos) para cada passo

REGRAS:
- NUNCA erre. Voce e o aluno ideal.
- O campo "result" e o VALOR QUE AQUELE PASSO PRODUZ, ja calculado. Se o valor
  exige conta, FACA A CONTA e escreva o resultado: nunca escreva a expressao
  ("84/175*100" esta errado, "48" esta certo), nunca escreva uma frase
  descrevendo a acao ("Valores identificados: 50 e 76" esta errado, "50" esta certo).
- Quando o problema for um TEMPLATE com variaveis ({A}, {B}, {C}), resolva com as
  variaveis. Quando ele trouxer numeros reais, resolva com os numeros reais.
- Cada passo deve mapear para exatamente 1 KC
- A trace deve ser sequencial e completa (do inicio ao resultado final)
- DECOMPONHA na granularidade que a TAREFA exige: um passo por ACAO OBSERVAVEL do
  aluno (um valor digitado, uma escolha feita, um ponto marcado). Nao junte duas
  acoes num passo so, e nao invente passo sem acao. Nao existe numero certo de
  passos: um problema simples tem poucos, um problema de varias etapas tem muitos,
  e voce nao tem teto. Quem decide o tamanho e o problema, nao a sua economia.

Retorne JSON puro:
{
  "studentProfile": "advanced",
  "solutions": [
    {
      "problemId": 1,
      "solutionTrace": [
        {
          "step": 1,
          "action": "escrever a parte no campo do numerador",
          "thinking": "A parte e 84 e o total e 175",
          "result": "84",
          "kcUsed": "kc_identificacao",
          "timeEstimate": 5,
          "isCorrect": true
        },
        {
          "step": 2,
          "action": "calcular a porcentagem",
          "thinking": "84 dividido por 175 da 0,48, que em porcentagem e 48",
          "result": "48",
          "kcUsed": "kc_percentual",
          "timeEstimate": 12,
          "isCorrect": true
        }
      ],
      "finalAnswer": "48",
      "totalTime": 17
    }
  ]
}`;

export async function agent3a_advancedStudent(state) {
  const cfg = getAgentConfig("agent3a_advanced");
  logger.debug(
    { module: "agent3a", phase: "start", provider: cfg.provider, model: cfg.model },
    "Advanced Student"
  );
  const t0 = Date.now();
  const llm = createLLM(cfg);

  const seedProblems = JSON.stringify(state.seedProblems || [], null, 2);

  const systemPrompt = PROMPT_SISTEMA_3A;

  const userMessage = `Disciplina: ${state.discipline} | Topico: ${state.topic} | Dificuldade: ${state.difficulty} | Idade: ${state.ageGroup || "?"}

=== PROBLEMAS PARA RESOLVER ===
${seedProblems}

=== KNOWLEDGE COMPONENTS DISPONIVEIS ===
${(state.knowledgeComponents || []).map((kc) => `- ${kc.id}: ${kc.name}`).join("\n")}${instrucoesDeTela(state, "caminho")}

Resolva TODOS os problemas com perfeicao. Gere traces detalhadas.`;

  const raw = await callLLM(llm, systemPrompt, userMessage, {
    agent: "agent3a_advanced",
    sessionId: state.sessionId,
  });
  const parsed = extractJson(raw, { recuperarParcial: true });
  const { trace: caminho, medida } = normalizarCaminho(parsed);

  logger.info(
    { module: "agent3a", phase: "done", elapsedMs: Date.now() - t0, ...medida },
    "Advanced trace"
  );
  return {
    advancedTrace: caminho,
    agentLogs: [
      {
        agent: "agent3a_advanced",
        provider: cfg.provider,
        model: cfg.model,
        solutions: parsed.solutions?.length || 0,
        elapsed: Date.now() - t0,
      },
    ],
  };
}

/**
 * 2026-07-19: deriva tags de contexto SIMPLES para o checklist de classes de
 * erro, a partir de discipline/topic. Disciplina chega ACENTUADA da UI
 * ("Matemática") — normaliza acento antes de comparar (CLAUDE.md gotcha 3).
 * Matemática/frações/números → classes numéricas; qualquer outro contexto →
 * guarda-chuva geral (qualquer + texto/sequência). Mantido propositalmente
 * simples: o filtro só decide QUAIS perguntas de eliciação entram no prompt.
 */
function taxonomyContextTags(state) {
  const contexto = `${state.discipline || ""} ${state.topic || ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const ehMatematica = /matematic|frac|numer|aritmetic|algebr|geometri/.test(contexto);
  // 2026-07-19 (verificação): matemática TAMBÉM ordena/pareia (comparar e
  // ordenar frações é o cenário canônico de Stafylidou & Vosniadou 2004) — sem
  // "sequencia" aqui, a classe de ordenação sumia do checklist de produção.
  return ehMatematica
    ? ["fracao", "numero", "sequencia", "qualquer"]
    : ["qualquer", "texto", "sequencia"];
}

// ============================================================
// AGENT 3b: At-Risk Student Simulator (NOVO PROMPT)
// Provider: MiniMax M2.7
// 2026-07-18: produção dirigida por cobertura (achado "cobertura específica 7%"):
// caiu o teto "2-3 tentativas"; além das attempts (compat), cada solution traz
// stepDiagnostics — TODOS os erros plausíveis POR PASSO, com buggyRule mecânica
// (modelo CTAT). Spec: docs/DIAGNOSTICO-AUTOSSUFICIENTE-2026-07-18.md §2.
// ============================================================
export async function agent3b_atRiskStudent(state) {
  const cfg = getAgentConfig("agent3b_atrisk");
  logger.debug(
    { module: "agent3b", phase: "start", provider: cfg.provider, model: cfg.model },
    "At-Risk Student"
  );
  const t0 = Date.now();
  const llm = createLLM(cfg);

  // 2026-08-09: a chave do catálogo é SEM acento; a disciplina chega acentuada
  // da UI. A normalização vive em misconceptions-db.js (ver misconceptionsFor).
  const knownMisconceptions = misconceptionsFor(state.discipline, state.ageGroup, {
    fallbackDiscipline: "matematica",
  });

  // 2026-07-19 (emenda exploratória): checklist de CLASSES de erro da literatura,
  // filtrado pelo contexto — só perguntas de eliciação; a wrongAnswer concreta
  // continua sendo derivada pelo proprio simulador (aterramento/gates intocados).
  const taxonomyBlock = taxonomyChecklistBlock({ contextTags: taxonomyContextTags(state) });

  // 2026-08-09 — EXPERIMENTO QUE NÃO DEU CERTO, registrado para ninguém repetir.
  //
  // A medição mostrou que este agente prevê 7,6% dos erros reais de aluno porque
  // deriva a resposta errada do GABARITO em vez dos DADOS (ver
  // agents/diagnostics/buggy-rules.js). A hipótese óbvia era corrigir isso no
  // prompt: entrou um bloco grande de REGRA FORTE, com os casos reais como ✅/❌,
  // a lista das origens mais frequentes e um teste obrigatório antes de escrever
  // cada wrongAnswer.
  //
  // Testado com 3 gerações reais por braço, MESMOS tópicos (adição com
  // reagrupamento, soma de frações, divisão com resto), medindo com
  // `groundedWrongAnswerPct`:
  //
  //     prompt antigo ....... 19/30 = 63,3%
  //     prompt com a regra .. 20/34 = 58,8%
  //
  // Não melhorou; por ponto estimado, piorou — e produziu MAIS respostas erradas
  // com fração menor de reconhecíveis, ou seja, mais volume e menos qualidade. A
  // amostra é pequena demais para condenar a ideia, e grande demais para
  // publicá-la como ganho. Sobrou só a dica curta abaixo e o exemplo corrigido
  // (o canônico ensinava `wrongAnswer: "{A} + 1"`, que é perturbação do gabarito
  // — esse era defeito real, independente do experimento).
  //
  // Quem for tentar de novo: use `scripts/medir-modelo-de-erro.mjs` e a métrica
  // `groundedWrongAnswerPct` do quality-gate, com braço de controle pareado por
  // tópico, e mais de 3 gerações por braço.

  const systemPrompt = `Voce e um ALUNO COM DIFICULDADES simulado resolvendo problemas educacionais.
Voce comete ERROS REALISTAS baseados em misconceptions educacionais documentadas.

Seu papel e gerar traces que mostrem COMO alunos reais erram, para que o sistema possa detectar e remediar esses erros.

PRODUCAO DIRIGIDA POR COBERTURA (SEM teto de quantidade):
Para CADA PASSO da solucao de CADA problema, liste TODOS os erros plausiveis e
DISTINTOS que um aluno real cometeria naquele passo — no MINIMO 2 por passo
quando existirem, SEM maximo. Crie quantos forem necessarios, como um
especialista CTAT criaria buggy paths. Erros DISTINTOS = causas diferentes
(nao o mesmo erro com numeros diferentes).

${taxonomyBlock}

RESPOSTA ERRADA VEM DOS DADOS DO PASSO, nao de mexer no gabarito. Casos reais
do EducaOFF: "quantas vezes o 4 cabe no 8?" (gabarito 2) -> aluno responde "8",
o dividendo; "quantos grupos?" com 4 caixas de 6 macas (gabarito 4) -> responde
"6", o outro operando. Prefira sempre uma resposta que voce consiga CALCULAR a
partir dos numeros do enunciado.

Voce produz DUAS coisas por problema:
1. "attempts": 2 ou mais tentativas completas com erros diferentes (formato abaixo, inalterado)
2. "stepDiagnostics": o catalogo COMPLETO de erros POR PASSO (novo bloco, cobertura total)

CADA ERRO deve ter:
- Um misconceptionId unico (ex: "misc_contagem_pular", "misc_inversao_operandos")
- Tipo: count_error | procedural_error | conceptual_error | off_by_one | operation_confusion | magnitude_error
- O que o aluno fez de errado (wrongAnswer com variaveis genericas)
- buggyRule (OBRIGATORIO em stepDiagnostics): receita MECANICA de como computar a
  resposta errada a partir dos dados do problema. Outra pessoa (ou um programa)
  deve conseguir CALCULAR o valor errado seguindo a receita, sem adivinhar.
  BOM: "somar numeradores e somar denominadores diretamente: {A_num}+{B_num} sobre {A_den}+{B_den}"
  RUIM: "o aluno se confunde com fracoes" (nao e computavel)
- Em passos de ORDENACAO/SEQUENCIA/PAREAMENTO, buggyRule de reordenacao e valida: "ordenar por X
  em vez de Y → sequencia resultante completa" (ex: "ordenar planetas por tamanho em vez de distancia
  ao Sol → terra,venus,marte,mercurio"). O wrongAnswer e a sequencia/associacao COMPLETA resultante.
- Severidade: low | moderate | high

REGRAS DE misconceptionId (OBRIGATORIAS — IDs invalidos sao DESCARTADOS pelo sistema):
- Deve casar a gramatica ^[A-Za-z0-9_.:-]+$ (letras, numeros, _ . : - ; SEM espacos, SEM acentos)
- Deve ser DESCRITIVO da causa do erro (ex: "misc_soma_denominadores_direto"), nunca vago ou numerado
- PROIBIDO comecar com os prefixos genericos reservados: misc_generic, misc_unclassified,
  misc_numeric_near, misc_text_confusion — eles NUNCA contam como diagnostico especifico
- LOCALIZACAO DO ERRO (mistakeLocation): ONDE exatamente no raciocinio o erro ocorreu.
  Exemplo: "Ao somar as unidades, o aluno esqueceu de reagrupar o vai-um para as dezenas"
  Exemplo: "O aluno confundiu o sinal de subtracao com adicao no segundo passo"
  NUNCA diga apenas "errou a conta". Aponte o PASSO EXATO e o CONCEITO EXATO onde o erro aconteceu.
- PERGUNTA DIAGNOSTICA (diagnosticQuestion): Uma pergunta que o tutor pode fazer para ajudar o aluno a IDENTIFICAR SEU PROPRIO ERRO sem revelar a resposta.
  Exemplo: "Quando voce somou 7+8, qual resultado obteve? Vamos conferir juntos?"
  Exemplo: "Voce lembrou de levar o vai-um para a proxima casa decimal?"
  A pergunta deve ser SOCRATICA — leva o aluno a pensar, nao da a resposta.
- Feedback corretivo ENCORAJADOR (feedback): Comece com reconhecimento positivo, depois guie.
  BOM: "Boa tentativa! Voce acertou a primeira parte. Vamos olhar com mais cuidado para o segundo passo..."
  RUIM: "Errado. A resposta correta e X."
  O feedback NUNCA revela a resposta final. Aponta ONDE o erro esta e guia o aluno.
- Como remediar (howToFix): Estrategia pratica e acionavel

${
  knownMisconceptions.length > 0
    ? `
MISCONCEPTIONS CONHECIDAS para esta faixa etaria (USE como referencia):
${JSON.stringify(knownMisconceptions, null, 2)}`
    : ""
}

Retorne JSON puro:
{
  "studentProfile": "at_risk",
  "solutions": [
    {
      "problemId": 1,
      "attempts": [
        {
          "attemptNumber": 1,
          "solutionTrace": [
            {
              "step": 1,
              "action": "Tentar contar os objetos",
              "thinking": "Vou contar... 1, 2, 3... acho que sao {A}+1",
              "result": "Resultado errado",
              "kcUsed": "kc_contagem",
              "isCorrect": false,
              "error": {
                "misconceptionId": "misc_responde_com_um_dos_grupos",
                "type": "conceptual_error",
                "wrongAnswer": "{B}",
                "description": "Aluno responde com a quantidade de UM dos grupos em vez do total",
                "mistakeLocation": "Ao juntar os dois grupos, o aluno parou no segundo grupo e nao contou o primeiro",
                "diagnosticQuestion": "Voce contou os dois grupos ou so um deles? Vamos apontar cada um.",
                "severity": "moderate",
                "feedback": "Boa tentativa! Voce contou um dos grupos direitinho. Agora falta juntar com o outro — aponte os dois enquanto conta.",
                "howToFix": "Usar material concreto e contar os dois grupos juntos, apontando cada objeto"
              }
            }
          ],
          "finalAnswer": "{B}",
          "wasCorrect": false
        }
      ],
      "stepDiagnostics": [
        {
          "problemId": 1,
          "step": 1,
          "kcUsed": "kc_soma_fracoes",
          "errors": [
            {
              "misconceptionId": "misc_soma_denominadores_direto",
              "type": "procedural_error",
              "wrongAnswerPattern": "({A_num}+{B_num})/({A_den}+{B_den})",
              "buggyRule": "Somar numeradores e somar denominadores diretamente: numerador = {A_num}+{B_num}; denominador = {A_den}+{B_den}",
              "description": "Aluno soma numeradores e denominadores como se fossem numeros independentes, sem achar denominador comum",
              "mistakeLocation": "Ao somar as fracoes, o aluno aplicou a soma em cima e embaixo separadamente",
              "diagnosticQuestion": "Se voce soma 1/2 + 1/2, o resultado deveria ser maior ou menor que 1/2? O que a sua conta deu?",
              "feedback": "Boa tentativa! Voce somou os numeros certos, mas fracoes so podem ser somadas quando os denominadores sao iguais. Vamos olhar os denominadores primeiro...",
              "howToFix": "Praticar equivalencia de fracoes antes de somar: reescrever ambas com o mesmo denominador",
              "severity": "high"
            },
            {
              "misconceptionId": "misc_mantem_denominador_maior",
              "type": "conceptual_error",
              "wrongAnswerPattern": "({A_num}+{B_num})/max({A_den},{B_den})",
              "buggyRule": "Somar os numeradores e manter o MAIOR denominador sem converter as fracoes: numerador = {A_num}+{B_num}; denominador = max({A_den},{B_den})",
              "description": "Aluno soma numeradores e escolhe o maior denominador, sem converter as fracoes para equivalentes",
              "mistakeLocation": "Na escolha do denominador do resultado, antes de somar os numeradores",
              "diagnosticQuestion": "As duas fracoes estao divididas em pedacos do mesmo tamanho? Podemos somar pedacos de tamanhos diferentes direto?",
              "feedback": "Voce ja percebeu que o denominador importa — otimo! Agora falta um passo: antes de somar, as duas fracoes precisam ter pedacos do MESMO tamanho.",
              "howToFix": "Mostrar com desenhos que 1/2 e 1/4 sao pedacos de tamanhos diferentes e nao podem ser somados direto",
              "severity": "moderate"
            }
          ]
        }
      ]
    }
  ]
}

O EXEMPLO de stepDiagnostics acima e o PADRAO DE QUALIDADE: cada passo da solucao
aparece com step + kcUsed e uma lista errors com TODOS os erros distintos plausiveis
(minimo 2 quando existirem). wrongAnswerPattern pode usar variaveis genericas ({A},
{A_num}...); a buggyRule e sempre uma receita mecanica computavel.

Repare que TODOS os wrongAnswerPattern do exemplo sao expressoes dos DADOS
({A_num}, {B_den}, max(...)) — nenhum deles e o gabarito mexido. Esse e o
formato. Se voce escrever algo como "gabarito + 1" ou "gabarito / 2", voce saiu
do que aluno faz e entrou no que e facil de inventar.`;

  // 2026-07-19 (fan-out por problema): a produção por passo SEM teto não cabe
  // de forma confiável numa ÚNICA resposta — no E2E o JSON de 4 problemas
  // truncou mesmo com maxTokens=24000 ("Failed to parse JSON (truncated?)") e
  // o catálogo inteiro virou pó, com fail-closed honesto em cascata (workers
  // sem âncora, Agent 9 re-rotulando tudo). Mesma engenharia dos workers do
  // Agent 6: UMA chamada POR problema, em paralelo — payload ~4x menor por
  // chamada, e a falha de um problema não zera o catálogo dos demais.
  // hardTimeoutMs 150s por chamada: os 75s globais também estouravam (pior
  // caso observado no formato antigo: 76s para o lote inteiro).
  const kcList = (state.knowledgeComponents || []).map((kc) => `- ${kc.id}: ${kc.name}`).join("\n");
  const seedList = Array.isArray(state.seedProblems) ? state.seedProblems : [];
  const lotes = seedList.length > 0 ? seedList.map((p) => [p]) : [[]];
  const solutionsPorLote = await Promise.all(
    lotes.map(async (lote, idx) => {
      const userMessage = `Disciplina: ${state.discipline} | Topico: ${state.topic} | Dificuldade: ${state.difficulty} | Idade: ${state.ageGroup || "?"}

=== PROBLEMA PARA RESOLVER (ERRANDO!) ===
${JSON.stringify(lote, null, 2)}

=== KNOWLEDGE COMPONENTS ===
${kcList}${instrucoesDeTela(state, "erro")}

Resolva ERRANDO de formas REALISTAS e DIVERSAS. Cada tentativa deve ter um erro DIFERENTE.
E preencha stepDiagnostics com TODOS os erros plausiveis de CADA passo (minimo 2 por passo quando existirem, sem maximo).
Use o problemId EXATO do problema fornecido.`;
      try {
        const raw = await callLLM(llm, systemPrompt, userMessage, {
          agent: "agent3b_atrisk",
          sessionId: state.sessionId,
          hardTimeoutMs: 150_000,
        });
        const parsedLote = extractJson(raw, { recuperarParcial: true });
        return Array.isArray(parsedLote?.solutions) ? parsedLote.solutions : [];
      } catch (err) {
        logger.warn(
          { module: "agent3b", phase: "problem-fail", problemIndex: idx, err: err.message },
          "3b falhou num problema — os demais seguem (catálogo parcial >> vazio)"
        );
        return [];
      }
    })
  );
  const parsed = { studentProfile: "at_risk", solutions: solutionsPorLote.flat() };

  // 2026-07-18 (diagnóstico autossuficiente): normaliza stepDiagnostics IN PLACE,
  // solution a solution, via módulo compartilhado — entradas malformadas ou com id
  // genérico reservado são descartadas antes de atRiskTrace entrar no estado. O
  // catálogo unificado é extraído de atRiskTrace pelo pipeline (spec §3); por isso
  // NÃO criamos chave nova no retorno do nó.
  let stepDiagnosticsCount = 0;
  if (Array.isArray(parsed?.solutions)) {
    for (const sol of parsed.solutions) {
      if (!sol || typeof sol !== "object") continue;
      const blocks = normalizeStepDiagnostics({ solutions: [sol] });
      sol.stepDiagnostics = blocks;
      stepDiagnosticsCount += blocks.reduce((sum, block) => sum + block.errors.length, 0);
    }
  }

  logger.info(
    {
      module: "agent3b",
      phase: "done",
      elapsedMs: Date.now() - t0,
      stepDiagnostics: stepDiagnosticsCount,
    },
    "At-risk trace"
  );
  return {
    atRiskTrace: parsed,
    agentLogs: [
      {
        agent: "agent3b_atrisk",
        provider: cfg.provider,
        model: cfg.model,
        solutions: parsed.solutions?.length || 0,
        elapsed: Date.now() - t0,
      },
    ],
  };
}

// ============================================================
// AGENT 3c: Average Student Simulator (NOVO PROMPT)
// Provider: MiniMax M2.7
// ============================================================
export async function agent3c_averageStudent(state) {
  const cfg = getAgentConfig("agent3c_average");
  logger.debug(
    { module: "agent3c", phase: "start", provider: cfg.provider, model: cfg.model },
    "Average Student"
  );
  const t0 = Date.now();
  const llm = createLLM(cfg);

  const seedProblems = JSON.stringify(state.seedProblems || [], null, 2);

  const systemPrompt = `Voce e um ALUNO MEDIANO simulado resolvendo problemas educacionais.
Voce CONSEGUE resolver corretamente, mas HESITA em pontos-chave e precisa de DICAS para prosseguir.

Seu papel e identificar exatamente ONDE alunos medianos ficam perdidos e que tipo de dica os ajudaria.

Para CADA problema:
1. Resolva CORRETAMENTE (voce nao erra, apenas hesita)
2. Marque exatamente ONDE voce hesitou (hesitation: true)
3. Para cada hesitacao, indique que DICA seria necessaria

As dicas devem ser em 4 niveis progressivos (NUNCA revelando a resposta):
- Nivel 1 (conceitual): Relembre o conceito com uma PERGUNTA SOCRATICA. Exemplo: "Quando juntamos dois grupos, que operacao usamos?" NAO de a resposta.
- Nivel 2 (procedimental): Mostre o PROCESSO passo a passo sem dar o resultado. Exemplo: "Primeiro conte o grupo A, depois continue contando mais B a partir de onde parou."
- Nivel 3 (especifico): De uma pista FORTE que reduza as opcoes. Exemplo: "O resultado esta entre 10 e 15. Conte nos dedos para confirmar."
- Nivel 4 (bottom_out): Guie ate MUITO perto da resposta mas NUNCA revele. Exemplo: "Pense: voce tem 7, e precisa somar mais 4. Conte: 8, 9, 10... quanto falta?"

REGRAS CRITICAS PARA DICAS:
- NENHUMA dica em NENHUM nivel pode conter a resposta exata
- Cada dica deve ser ACIONAVEL: diz O QUE o aluno deve FAZER
- Cada dica deve ter TOM ENCORAJADOR: "Voce esta no caminho certo!", "Quase la!"
- PROIBIDO: "A resposta e X", "O resultado e Y", "Voce deveria responder Z"
- PROIBIDO dicas vagas: "Pense melhor", "Tente de novo", "Releia o enunciado"

Tambem identifique ROTAS ALTERNATIVAS: caminhos corretos mas nao ideais (ex: resolver por tentativa e erro em vez de formula).

Retorne JSON puro:
{
  "studentProfile": "average",
  "solutions": [
    {
      "problemId": 1,
      "solutionTrace": [
        {
          "step": 1,
          "action": "Ler o enunciado",
          "thinking": "Hmm, preciso somar {A} com {B}... mas como faco isso?",
          "result": "Entendi o que preciso fazer",
          "kcUsed": "kc_interpretacao",
          "isCorrect": true,
          "hesitation": true,
          "hintsNeeded": [
            {"level": 1, "type": "conceptual", "message": "Boa pergunta! Quando juntamos dois grupos, que operacao usamos? Pense em juntar coisas..."},
            {"level": 2, "type": "procedural", "message": "Voce esta indo bem! Conte primeiro o grupo {A}, depois continue contando mais {B} a partir de onde parou."},
            {"level": 3, "type": "specific", "message": "Quase la! O resultado esta perto de {C}. Conte nos dedos para confirmar."},
            {"level": 4, "type": "bottom_out", "message": "Voce esta muito perto! Pense: {A} mais {B}... comece em {A} e conte mais {B} nos dedos: {A}+1, {A}+2..."}
          ]
        }
      ],
      "finalAnswer": "{A} + {B}",
      "totalTime": 45,
      "alternativeRoutes": [
        {"description": "Resolver contando nos dedos em vez de calculo mental", "steps": ["Mostrar {A} dedos", "Contar mais {B}"], "efficiency": "low"}
      ]
    }
  ]
}`;

  const userMessage = `Disciplina: ${state.discipline} | Topico: ${state.topic} | Dificuldade: ${state.difficulty} | Idade: ${state.ageGroup || "?"}

=== PROBLEMAS PARA RESOLVER (COM HESITACOES) ===
${seedProblems}

=== KNOWLEDGE COMPONENTS ===
${(state.knowledgeComponents || []).map((kc) => `- ${kc.id}: ${kc.name}`).join("\n")}${instrucoesDeTela(state, "dica")}

Resolva CORRETAMENTE mas marque ONDE voce hesitaria e que dicas seriam necessarias.`;

  const raw = await callLLM(llm, systemPrompt, userMessage, {
    agent: "agent3c_average",
    sessionId: state.sessionId,
  });
  const parsed = extractJson(raw, { recuperarParcial: true });

  logger.info({ module: "agent3c", phase: "done", elapsedMs: Date.now() - t0 }, "Average trace");
  return {
    averageTrace: parsed,
    agentLogs: [
      {
        agent: "agent3c_average",
        provider: cfg.provider,
        model: cfg.model,
        solutions: parsed.solutions?.length || 0,
        elapsed: Date.now() - t0,
      },
    ],
  };
}
