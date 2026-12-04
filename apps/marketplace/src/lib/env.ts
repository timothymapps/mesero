import { getEnv } from '@mesero/env';

/** Validated configuration for apps/marketplace (fails fast with variable names, never values). */
export const env = () => getEnv('marketplace');
