import { getEnv } from '@mesero/env';

/** Validated configuration for apps/payments (fails fast with variable names, never values). */
export const env = () => getEnv('payments');
