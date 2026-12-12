/**
 * agent0b-interface-blueprint.js — a TELA vem antes do grafo.
 *
 * Por que este nó existe.
 *
 * No CTAT o autor humano faz nesta ordem: primeiro monta a interface do aluno
 * (campos, botões, menus), depois abre o Behavior Recorder e **demonstra** sobre
 * aquela tela — cada ação vira uma aresta com a tripla (Selection, Action, Input),
 * onde `Selection` é o id de um campo que já existe.
 *
 * A pipeline do EducaOFF fazia o contrário. A ordem era:
 *
 *   agent0/agent1 → agent2_seed → alunos simulados (3a/3b/3c) → graphForge
 *   → agent6 → ui_designer ←── só AQUI cada passo ganhava seu componente
 *
 * Ou seja, os agentes-aluno autoravam o grafo **seis nós antes** de existir
 * qualquer tela. A consequência foi medida na validação contra o CTAT de
 * 22/08/2026: o especialista cataloga "o aluno escolheu multiplicar quando devia
 * dividir" como erro — 31% do catálogo conceitual do pacote 8.12 — e o robô
 * previa ZERO erros dessa natureza. Não por incapacidade do modelo: quando o 3b
 * roda, não existe menu nenhum sobre o qual errar.
 *
 * Este nó produz o `interfaceBlueprint`: a lista ordenada de campos com que o
 * aluno vai interagir, cada um com um componente do registry real. Ele roda
 * depois do `agent2_seed` (que dá a tarefa concreta) e ANTES dos alunos
 * simulados, que passam a autorar sobre uma tela que já existe — exatamente como
 * o especialista no CTAT, e exatamente como o Envelope A do experimento de
 * validação já fazia.
 *
 * Vocabulário FECHADO: `componente` só pode ser um id do registry, senão o campo
 * é descartado. Um blueprint que cite componente inexistente não é uma tela.
 */

import { z } from "zod";
import { createLLM, callLLM, extractJson, getAgentConfig } from "../pipeline-core.js";
import { buildCatalogBrief, loadRegistry } from "../component-registry/index.js";
import { logger } from "../../lib/logger.js";

/**
 * Opção INVARIANTE: vale para qualquer problema do mesmo tópico.
 *
 * O blueprint é desenhado uma vez, olhando um problema-semente, e depois vale
 * para os três problemas que o agente 6 materializa — com números diferentes. É
 * a mesma lógica da Mass Production do CTAT: a interface é fixa, os dados variam.
 * Por isso um menu de `*` e `/` funciona sempre, e um menu de "0,20 | 0,80" só
 * pode estar certo em um dos problemas.
 *
 * 2026-08-22: 11 campos de escolha fechada foram desfeitos numa única geração
 * porque o desenhista listou valores calculados como opções. Um valor numérico
 * como opção é sinal de que o campo foi desenhado para UM problema, não para a
 * tarefa.
 */
function opcaoInvariante(v) {
  const t = String(v ?? "").trim();
  if (!t) return false;
  // Número puro (com vírgula, ponto, sinal, %, fração) é valor calculado.
  return !/^[-+]?\d+([.,]\d+)?\s*%?$/.test(t) && !/^[-+]?\d+\s*\/\s*\d+$/.test(t);
}

/** Componentes cujo espaço de resposta é FECHADO: errar a escolha é erro real. */
const ESCOLHA_FECHADA = new Set([
  "dropdown",
  "multiple_choice",
  "image_choice",
  "true_false",
  "equation_builder",
  "card_sort",
  "matching_pairs",
  "word_matcher",
]);

const CampoSchema = z.object({
  id: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z][a-z0-9_]*$/, "id deve ser slug minúsculo"),
  componente: z.string().min(2).max(40),
  papel: z.string().min(4).max(160),
  // 80, não 32: estratégia em palavras ("dividir a medida real pela do modelo")
  // é justamente a opção que torna o raciocínio observável, e truncá-la deixa
  // duas alternativas indistinguíveis na tela do aluno.
  opcoes: z.array(z.string().min(1).max(80)).max(12).optional(),
});

const BlueprintSchema = z.object({
  campos: z.array(CampoSchema).min(1).max(12),
  justificativa: z.string().max(400).optional(),
});

/** Aparas antes do schema: erro de forma não pode custar a tela inteira. */
function aparar(bruto) {
  if (!bruto || typeof bruto !== "object") return bruto;
  const campos = Array.isArray(bruto.campos) ? bruto.campos : [];
  return {
    campos: campos.slice(0, 12).map((c) => {
      if (!c || typeof c !== "object") return c;
      const limpo = { ...c };
      // O id vem como rótulo humano com frequência ("Fator de escala"). Vira slug
      // em vez de derrubar o campo: o que importa é ser estável e único.
      if (typeof limpo.id === "string") {
        limpo.id = limpo.id
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 40);
        if (!/^[a-z]/.test(limpo.id)) limpo.id = `campo_${limpo.id}`.slice(0, 40);
      }
      // `papel` e `justificativa` são texto livre: truncar é sempre melhor do que
      // recusar. Foi assim que a tela inteira sumiu em 22/08 — o modelo escreveu
      // uma justificativa longa e o schema derrubou os cinco campos junto.
      if (typeof limpo.papel === "string") limpo.papel = limpo.papel.trim().slice(0, 160);
      if (Array.isArray(limpo.opcoes)) {
        limpo.opcoes = limpo.opcoes
          .filter((o) => o !== null && o !== undefined)
          .map((o) => String(o).slice(0, 80))
          .filter((o) => o.length > 0)
          .slice(0, 12);
        if (limpo.opcoes.length === 0) delete limpo.opcoes;
      } else if (limpo.opcoes !== undefined) {
        delete limpo.opcoes;
      }
      return limpo;
    }),
    justificativa:
      typeof bruto.justificativa === "string" ? bruto.justificativa.slice(0, 400) : undefined,
  };
}

export const SYSTEM_BLUEPRINT = `Você é um DESENHISTA DE INTERFACE de tutor inteligente, no paradigma do CTAT.

Sua tarefa: dado um problema e as habilidades envolvidas, definir A TELA que o aluno vai usar. Não resolva o problema. Não escreva dicas. Apenas descreva os CAMPOS com que o aluno interage, na ordem em que ele os usa.

REGRAS
1. Cada campo tem um COMPONENTE escolhido do catálogo fornecido. Use o id exato do catálogo.
2. Um campo é um lugar onde o ALUNO AGE: digita, escolhe, arrasta, marca. Texto que só informa não é campo.
3. Quando o componente tem conjunto FECHADO de opções (menu, escolha, montagem por peças), liste as opções em "opcoes". Se o aluno precisa escolher entre operações, as opções são os símbolos ("+", "-", "*", "/").
4. Prefira decompor: se o aluno precisa escolher uma operação E digitar um resultado, são DOIS campos, não um.
5. Entre 2 e 8 campos. Uma tela com um campo só não ensina o caminho, ela só cobra a resposta.
6. AS OPÇÕES VALEM PARA QUALQUER PROBLEMA DO TÓPICO, NUNCA PARA UM SÓ. Esta tela é desenhada uma vez e usada em vários problemas com números diferentes. Opção pode ser operação ("*", "/"), relação ("maior", "menor", "igual"), unidade ("cm", "m") ou estratégia em palavras ("dividir pela escala", "multiplicar pela escala"). Opção NUNCA é um valor calculado: "0,80", "1,15", "3/10" só estariam certos em um dos problemas e errados nos outros.
7. TORNE A ESTRATÉGIA VISÍVEL. Quando a tarefa envolve uma decisão de estratégia — qual operação aplicar, qual relação vale, qual unidade usar, qual das grandezas é a base —, essa decisão MERECE UM CAMPO DE ESCOLHA PRÓPRIO, com as alternativas plausíveis listadas em "opcoes". É onde o erro de raciocínio fica observável: quem multiplica quando devia dividir escolhe a opção errada ali, e o tutor consegue diagnosticar. Se a decisão estiver embutida num campo de digitação, o erro vira só "número errado" e não se sabe por quê.
   Não force: tarefa que não tem decisão de estratégia real não ganha campo de escolha artificial.
8. VARIE O MODO DE RESPOSTA. Uma tela inteira de campos do mesmo tipo é uma tela monótona. Se todos os campos ficaram de digitação, revise: quase sempre um deles é, na verdade, uma escolha (a estratégia da regra 6) ou uma construção (montar a expressão, ordenar as etapas).
6. TORNE A ESCOLHA DE ESTRATÉGIA VISÍVEL. Se resolver a tarefa exige uma decisão (qual operação, qual relação, qual unidade, qual representação), essa decisão é um CAMPO DE ESCOLHA FECHADA, não algo que fica escondido dentro de uma conta. Um aluno que multiplica quando devia dividir errou de um jeito diagnosticável, e o tutor só consegue diagnosticar isso se a escolha tiver um campo próprio. Se a tarefa genuinamente não tem decisão desse tipo, não invente uma.
7. VARIE O MODO DE RESPOSTA. Uma tela em que todos os campos são o mesmo componente vira formulário: o aluno digita cinco números e nunca demonstra nada além de aritmética. Use pelo menos dois modos diferentes (digitar, escolher, montar, ordenar, arrastar) sempre que o conteúdo permitir.
8. A resposta de cada campo tem que CABER no componente do campo. Teclado numérico não mostra fração nem símbolo; se a resposta daquele passo é "3/4", o campo é de fração, não de teclado.

Retorne SOMENTE JSON puro:
{ "campos": [ { "id": "slug_minusculo", "componente": "id_do_catalogo", "papel": "o que o aluno faz aqui", "opcoes": ["*","/"] } ], "justificativa": "1 frase" }`;

/** Valida contra o registry real e devolve só o que existe de verdade. */
export async function validarBlueprint(bruto, opts = {}) {
  const aparado = aparar(bruto);
  let parsed = BlueprintSchema.safeParse(aparado);
  const descartadosPorForma = [];
  if (!parsed.success) {
    // Um campo malformado não pode custar os outros. Valida campo a campo e
    // segue com os que passarem, registrando os que caíram e por quê.
    const sobreviventes = (aparado?.campos || []).filter((c, i) => {
      const r = CampoSchema.safeParse(c);
      if (r.success) return true;
      descartadosPorForma.push({
        id: c?.id ?? `#${i + 1}`,
        motivo:
          `forma inválida: ${r.error.issues?.[0]?.path?.join(".") || "?"} ${r.error.issues?.[0]?.message || ""}`.trim(),
      });
      return false;
    });
    if (sobreviventes.length === 0) {
      return {
        campos: [],
        descartados: descartadosPorForma,
        erro: parsed.error.issues?.[0]?.message || "schema inválido",
      };
    }
    parsed = BlueprintSchema.safeParse({
      campos: sobreviventes,
      justificativa: aparado.justificativa,
    });
    if (!parsed.success) {
      return {
        campos: [],
        descartados: descartadosPorForma,
        erro: parsed.error.issues?.[0]?.message || "schema inválido",
      };
    }
  }
  const registry = opts.idsValidos
    ? new Set(opts.idsValidos)
    : new Set(Object.keys(await loadRegistry()));
  const campos = [];
  const descartados = [];
  const vistos = new Set();
  for (const campo of parsed.data.campos) {
    const comp = String(campo.componente).trim().toLowerCase().replace(/-/g, "_");
    if (!registry.has(comp) && !registry.has(comp.replace(/_/g, "-"))) {
      descartados.push({
        id: campo.id,
        componente: campo.componente,
        motivo: "componente fora do registry",
      });
      continue;
    }
    if (vistos.has(campo.id)) {
      descartados.push({ id: campo.id, motivo: "id repetido" });
      continue;
    }
    vistos.add(campo.id);
    let fechado = ESCOLHA_FECHADA.has(comp);
    if (fechado && campo.opcoes?.length && !campo.opcoes.every(opcaoInvariante)) {
      // Campo desenhado para UM problema. Como campo de escolha ele estaria certo
      // em no máximo um dos problemas materializados; como campo de digitação ele
      // está certo em todos.
      descartados.push({
        id: campo.id,
        motivo: `opções com valor calculado (${campo.opcoes
          .filter((o) => !opcaoInvariante(o))
          .slice(0, 3)
          .join(", ")}) — escolha fechada desfeita`,
      });
      fechado = false;
    }
    campos.push({
      id: campo.id,
      componente: comp,
      papel: campo.papel,
      escolhaFechada: fechado,
      // Opções só fazem sentido em espaço de resposta fechado. Num campo de
      // digitação livre elas seriam ficção, e o aluno nunca as veria.
      opcoes: fechado && campo.opcoes?.length ? campo.opcoes : null,
      componenteDesenhado: comp,
    });
  }
  return {
    campos,
    descartados: [...descartadosPorForma, ...descartados],
    justificativa: parsed.data.justificativa || null,
  };
}

/** Texto curto da tela, para entrar no prompt dos agentes-aluno. */
export function descreverBlueprint(blueprint) {
  if (!blueprint?.campos?.length) return null;
  const linhas = blueprint.campos.map((c, i) => {
    const opcoes = c.opcoes ? `  OPÇÕES FECHADAS: ${c.opcoes.join(" | ")}` : "";
    return `${i + 1}. campo "${c.id}" (${c.componente}) — ${c.papel}${opcoes}`;
  });
  return `A TELA que o aluno usa tem ${blueprint.campos.length} campo(s), nesta ordem:\n${linhas.join("\n")}`;
}

export async function agent0b_interfaceBlueprint(state) {
  const t0 = Date.now();
  const cfg = getAgentConfig("agent0b_blueprint");
  const llm = createLLM(cfg);

  const kcs = (state.knowledgeComponents || [])
    .map((k) => `- ${k.id}: ${k.name || k.id}`)
    .join("\n");
  const seed = Array.isArray(state.seedProblems) ? state.seedProblems[0] : null;
  const catalogo = await buildCatalogBrief();

  const user = `Disciplina: ${state.discipline} | Tópico: ${state.topic} | Idade: ${state.ageGroup || "?"} | Dificuldade: ${state.difficulty || "medium"}

=== PROBLEMA DE EXEMPLO ===
${JSON.stringify(seed, null, 2)}

=== HABILIDADES ENVOLVIDAS ===
${kcs || "(não informadas)"}

=== CATÁLOGO DE COMPONENTES (use os ids exatos) ===
${catalogo}

Defina a tela.`;

  let blueprint = { campos: [], descartados: [], justificativa: null };
  try {
    const raw = await callLLM(llm, SYSTEM_BLUEPRINT, user, {
      agent: "agent0b_blueprint",
      sessionId: state.sessionId,
    });
    blueprint = await validarBlueprint(extractJson(raw) || {});
    if (blueprint.campos.length === 0) {
      // Tela vazia e tela RECUSADA pareciam a mesma coisa no log — foi o que
      // escondeu, em 22/08, duas gerações inteiras voltando à ordem antiga sem
      // que nada acusasse.
      logger.warn(
        {
          module: "agent0b",
          phase: "vazio",
          erro: blueprint.erro || null,
          descartados: blueprint.descartados,
          amostra: String(raw || "").slice(0, 300),
        },
        "Blueprint saiu sem nenhum campo utilizável"
      );
    }
  } catch (err) {
    // Sem blueprint a pipeline segue como antes: os agentes autoram sem tela e o
    // ui_designer escolhe o componente no fim. É degradação, não quebra.
    logger.warn(
      { module: "agent0b", phase: "fail", err: err.message },
      "Blueprint de interface indisponível"
    );
    return { interfaceBlueprint: null };
  }

  logger.info(
    {
      module: "agent0b",
      phase: "done",
      elapsedMs: Date.now() - t0,
      campos: blueprint.campos.length,
      comEscolhaFechada: blueprint.campos.filter((c) => c.escolhaFechada).length,
      descartados: blueprint.descartados.length,
      motivosDescarte: blueprint.descartados.map((d) => d.motivo).slice(0, 4),
    },
    "Interface blueprint"
  );

  return {
    interfaceBlueprint: blueprint.campos.length ? blueprint : null,
    agentLogs: [
      {
        agent: "agent0b_blueprint",
        provider: cfg.provider,
        model: cfg.model,
        campos: blueprint.campos.length,
        elapsed: Date.now() - t0,
      },
    ],
  };
}

export { ESCOLHA_FECHADA };
