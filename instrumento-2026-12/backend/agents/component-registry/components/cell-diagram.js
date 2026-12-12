/**
 * cell_diagram - selecao de organela em celula animal/vegetal.
 */

import { z } from "zod";

const componentPropsSchema = z
  .object({
    cellType: z.enum(["animal", "plant"]).optional(),
    highlightOrganelle: z.string().max(48).optional().nullable(),
    question: z.string().max(180).optional(),
  })
  .passthrough();

const ORGANELLES = {
  animal: new Set([
    "membrana_plasmatica",
    "citoplasma",
    "nucleo",
    "nucleolo",
    "mitocondria",
    "reticulo",
    "ribossomo",
    "golgi",
    "lisossomo",
  ]),
  plant: new Set([
    "parede_celular",
    "membrana_plasmatica",
    "citoplasma",
    "nucleo",
    "cloroplasto",
    "vacuolo",
    "mitocondria",
    "reticulo",
    "ribossomo",
  ]),
};

export default {
  id: "cell_diagram",
  rendererPath: "frontend/src/components/RichStep/CellDiagram.jsx",

  description: "Diagrama de celula animal/vegetal. Aluno clica na organela correta.",

  whenToUse: [
    "Identificar organelas em celula animal ou vegetal",
    "Localizacao visual de parte celular",
    "Resposta esperada e id de organela conhecida",
  ],

  whenNotToUse: [
    "Rotular varias organelas ao mesmo tempo (use diagram_labeler)",
    "Comparar celula animal vs vegetal por texto",
    "Organela que nao existe no desenho atual",
  ],

  schema: componentPropsSchema,

  answerContract: {
    accepts: ["text-short"],
    rejects: [
      "numeric-pure",
      "fraction",
      "time",
      "coordinate",
      "boolean",
      "ok-token",
      "mapping-pairs",
    ],
  },

  pedagogicalGuard: ({ ea = "", componentProps = {} }) => {
    const cellType = componentProps.cellType || "animal";
    const expected = String(ea || "").trim();
    if (!ORGANELLES[cellType]?.has(expected))
      return "expectedAnswer nao e organela conhecida para cellType";
    if (componentProps.highlightOrganelle && componentProps.highlightOrganelle !== expected) {
      return "highlightOrganelle deve bater com expectedAnswer para evitar pista contraditoria";
    }
    return null;
  },

  examples: [
    {
      context: "Ciencias EF - organelas",
      instruction: "Clique no nucleo da celula animal.",
      expectedAnswer: "nucleo",
      componentProps: { cellType: "animal", highlightOrganelle: "nucleo" },
    },
  ],
};
