/**
 * lib/logger.js — ADAPTADOR PÚBLICO (não é espelho da plataforma).
 *
 * Na plataforma este caminho entrega um `pino` configurado. Aqui ele entrega um
 * registrador mínimo com a mesma forma de uso (`logger.warn({campos}, "texto")`),
 * que escreve uma linha JSON por evento na saída de erro. O nível mínimo vem de
 * LOG_LEVEL (debug, info, warn, error); o padrão é warn.
 *
 * Os arquivos espelhados não mudam: quem cede é este adaptador.
 */
const NIVEIS = { debug: 20, info: 30, warn: 40, error: 50 };
const minimo = NIVEIS[String(process.env.LOG_LEVEL || "warn").toLowerCase()] ?? 40;

function emitir(nivel, a, b) {
  if (NIVEIS[nivel] < minimo) return;
  const campos = a && typeof a === "object" ? a : {};
  const msg = typeof a === "string" ? a : b;
  process.stderr.write(
    JSON.stringify({ level: NIVEIS[nivel], time: new Date().toISOString(), ...campos, msg }) + "\n"
  );
}

export const logger = {
  debug: (a, b) => emitir("debug", a, b),
  info: (a, b) => emitir("info", a, b),
  warn: (a, b) => emitir("warn", a, b),
  error: (a, b) => emitir("error", a, b),
  child: () => logger,
};
