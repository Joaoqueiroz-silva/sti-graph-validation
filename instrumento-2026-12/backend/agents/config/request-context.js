/**
 * agents/config/request-context.js — ADAPTADOR PÚBLICO (não é espelho da plataforma).
 *
 * Na plataforma este módulo carrega o contexto de uma requisição inteira,
 * inclusive a conexão de modelo de cada usuário. O instrumento usa quatro coisas
 * dele, e é só isso que este adaptador oferece:
 *
 *   - `customOverrides`: o modelo do experimento para cada agente (run.js);
 *   - `hardTimeoutFloorMs`: o piso do tempo limite de cada chamada (Emenda 7);
 *   - `autoRecoverCount`: quantas respostas truncadas foram recuperadas
 *     (extract-json.js soma aqui);
 *   - `isSimpleInterface()`: fora de uma requisição da plataforma é sempre falso.
 *
 * Mesmo mecanismo da plataforma: AsyncLocalStorage.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage();

export function runWithRequestContext(ctx, fn) {
  const seguro = {
    tier: ctx?.tier || "balanced",
    customOverrides: ctx?.customOverrides || {},
    outputLanguageDirective: "",
    autoRecoverCount: 0,
    hardTimeoutFloorMs: Number(ctx?.hardTimeoutFloorMs) || 0,
  };
  return storage.run(seguro, fn);
}

export function getRequestContext() {
  return (
    storage.getStore() || {
      tier: "balanced",
      customOverrides: {},
      outputLanguageDirective: "",
      autoRecoverCount: 0,
      hardTimeoutFloorMs: 0,
    }
  );
}

export function hasRequestContext() {
  return storage.getStore() !== undefined;
}

export function updateRequestContext(patch) {
  const store = storage.getStore();
  if (!store || !patch) return;
  Object.assign(store, patch);
}

export function isSimpleInterface() {
  return getRequestContext().richInterface === false;
}
