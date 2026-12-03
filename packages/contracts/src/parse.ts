import type { z } from 'zod';

/** Thrown by parseOut. Carries issue paths and codes only, never values. */
export class ContractOutputError extends Error {
  readonly issues: { path: string; code: string }[];
  constructor(issues: { path: string; code: string }[]) {
    super(`response failed contract: ${issues.map((i) => `${i.path || '(root)'} ${i.code}`).join(', ')}`);
    this.name = 'ContractOutputError';
    this.issues = issues;
  }
}

/**
 * Validates a value against a response schema before it leaves a service.
 * Unknown keys are stripped (zod objects strip by default), so internal fields such as
 * `addressLine` or a phone number cannot leak through a DTO by accident.
 */
export function parseOut<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ContractOutputError(
      result.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })),
    );
  }
  return result.data as z.output<S>;
}
