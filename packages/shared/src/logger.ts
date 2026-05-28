// Avoid process/import.meta — use globalThis so this works in browser, SW, and Node tests
const _g = globalThis as { process?: { env?: { NODE_ENV?: string } } };
const IS_PROD = _g.process?.env?.["NODE_ENV"] === "production";

type LogLevel = "debug" | "info" | "warn" | "error";

function makeLogger(ns: string) {
  const prefix = `[tgs:${ns}]`;

  function log(level: LogLevel, ...args: unknown[]): void {
    if (IS_PROD && level === "debug") return;
    console[level](prefix, ...args);
  }

  return {
    debug: (...args: unknown[]) => log("debug", ...args),
    info: (...args: unknown[]) => log("info", ...args),
    warn: (...args: unknown[]) => log("warn", ...args),
    error: (...args: unknown[]) => log("error", ...args),
  };
}

export const createLogger = makeLogger;
