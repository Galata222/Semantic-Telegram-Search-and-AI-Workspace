type LogLevel = "debug" | "info" | "warn" | "error";

interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

function makeLogger(ns: string): Logger {
  const prefix = `[tgs:${ns}]`;

  function log(level: LogLevel, ...args: unknown[]): void {
    const writer = console[level] ?? console.log;
    writer(prefix, ...args);
  }

  return {
    debug: (...args: unknown[]) => log("debug", ...args),
    info: (...args: unknown[]) => log("info", ...args),
    warn: (...args: unknown[]) => log("warn", ...args),
    error: (...args: unknown[]) => log("error", ...args),
  };
}

export const createLogger = makeLogger;
