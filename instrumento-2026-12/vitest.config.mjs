import { defineConfig } from "vitest/config";

/**
 * Os testes espelhados do instrumento que rodam SEM o corpus do especialista e
 * sem a infraestrutura privada da plataforma. Os demais (oráculos sobre o corpus
 * real, restrições de tela, e os que inspecionam o cliente LangChain da
 * plataforma) estão no espelho para leitura e rodam no repositório de origem.
 */
const T = "instrumento-2026-12/backend/evaluation/validacao_ctat_2026/__tests__";
export default defineConfig({
  test: {
    include: [
      `${T}/juiz.test.mjs`,
      `${T}/juiz-posterior.test.mjs`,
      `${T}/q4-enderecamento.test.mjs`,
      `${T}/inferencia.test.mjs`,
      `${T}/ancoragem.test.mjs`,
      `${T}/blueprint-do-envelope.test.mjs`,
      `${T}/campanha-emenda-6.test.mjs`,
    ],
    testTimeout: 30000,
  },
});
