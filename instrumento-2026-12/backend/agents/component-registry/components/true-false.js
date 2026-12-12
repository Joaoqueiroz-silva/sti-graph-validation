/**
 * true_false - pergunta booleana unica.
 *
 * O renderer legacy le step.config para labels/valores; componentProps existe
 * aqui apenas para o registry validar a intencao sem acoplar ao frontend.
 */

import { z } from "zod";

const componentPropsSchema = z
  .object({
    statement: z.string().min(4).max(220).optional(),
    trueValue: z.string().min(1).max(24).optional(),
    falseValue: z.string().min(1).max(24).optional(),
    trueLabel: z.string().min(1).max(40).optional(),
    falseLabel: z.string().min(1).max(40).optional(),
  })
  .passthrough();

const TRUE_VALUES = new Set([
  "verdadeiro",
  "true",
  "yes",
  "sim",
  "si",
  "verdadero",
  "verdadera",
  "vrai",
  "v",
]);
const FALSE_VALUES = new Set(["falso", "false", "no", "nao", "faux", "f"]);

function normalize(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function boolOf(value) {
  const norm = normalize(value);
  if (TRUE_VALUES.has(norm)) return true;
  if (FALSE_VALUES.has(norm)) return false;
  return null;
}

export default {
  id: "true_false",
  rendererPath: "frontend/src/components/VisualInputs.jsx",

  description: "Pergunta unica de verdadeiro/falso, com valores idioma-aware para PT/EN/ES/FR.",

  whenToUse: [
    "Uma afirmacao unica que o aluno deve marcar como verdadeira ou falsa",
    "Checagem binaria curta antes de seguir para uma atividade maior",
  ],

  whenNotToUse: [
    "Tres ou mais afirmacoes V/F sobre a mesma KC (use true_false_lab)",
    "Pergunta com mais de duas alternativas (use multiple_choice)",
    "Resposta numerica, textual, classificacao ou pareamento",
  ],

  schema: componentPropsSchema,

  answerContract: {
    accepts: ["boolean"],
    rejects: [
      "numeric-pure",
      "numeric-with-unit",
      "fraction",
      "time",
      "coordinate",
      "expression",
      "ok-token",
      "mapping-pairs",
      "assignment-map",
      "edge-map",
    ],
  },

  pedagogicalGuard: ({ ea = "", options = [], componentProps = {}, step = {} }) => {
    if (boolOf(ea) === null) return "expectedAnswer nao e booleano";
    if (Array.isArray(options) && options.length > 0) return "true_false nao deve usar options";
    const config = step.config || {};
    const trueValue = normalize(componentProps.trueValue || config.trueValue || "verdadeiro");
    const falseValue = normalize(componentProps.falseValue || config.falseValue || "falso");
    if (trueValue === falseValue) return "trueValue e falseValue iguais";
    return null;
  },

  examples: [
    {
      context: "Ciencias EF - afirmacao unica",
      instruction: "A minhoca possui coluna vertebral.",
      expectedAnswer: "falso",
      componentProps: { statement: "A minhoca possui coluna vertebral." },
    },
  ],
};
