import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // 2026-12-12: os testes ESPELHADOS do instrumento da rodada de 12/12/2026
    // ficam fora da suíte da raiz. Parte deles lê o corpus do especialista, que
    // não é publicado; os que não dependem do corpus rodam por
    // `npm run instrumento:test`.
    exclude: [...configDefaults.exclude, "protocol/archive/**", "instrumento-2026-12/backend/**"],
    // 2026-07-20: o default de 5 s do vitest dava falso negativo de reprodução em
    // hardware modesto (VPS pequena) — a suíte é 100% offline, então tempo extra
    // nunca mascara chamada de rede. Os dois testes realmente pesados
    // (campaign4-derived-checks: bootstraps; graph-hallucination.property:
    // 10.000 grafos) declaram timeouts próprios ainda maiores no arquivo.
    testTimeout: 30000,
  },
});
