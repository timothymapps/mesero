import { getEnv } from '@mesero/env';

/** Validated configuration for apps/workforce (fails fast with variable names, never values). */
export const env = () => getEnv('workforce');
