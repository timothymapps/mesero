import type pino from "pino";

/** Returns a child logger that stamps every line with the request id. */
export function withRequestLogger(logger: pino.Logger, requestId: string): pino.Logger {
  return logger.child({ requestId });
}
