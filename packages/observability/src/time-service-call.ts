import type pino from "pino";

export interface ServiceCallTarget {
  target: string;
  op: string;
}

/**
 * Times an async service call and logs exactly one line: `info` on success,
 * `warn` on failure (with the error name only). Arguments and results are
 * never logged. The original error is rethrown.
 */
export async function timeServiceCall<T>(
  logger: pino.Logger,
  { target, op }: ServiceCallTarget,
  fn: () => Promise<T>,
): Promise<T> {
  const start = performance.now();
  try {
    const result = await fn();
    logger.info({ target, op, ms: Math.round(performance.now() - start), ok: true });
    return result;
  } catch (err) {
    const error = err instanceof Error ? err.name : "NonError";
    logger.warn({
      target,
      op,
      ms: Math.round(performance.now() - start),
      ok: false,
      error,
    });
    throw err;
  }
}
