import { getEnv } from '@mesero/env';

/** Validated configuration for apps/web (fails fast with variable names, never values). */
export const env = () => getEnv('web');
