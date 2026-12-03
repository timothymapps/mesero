import { getEnv } from '@mesero/env';

/** Validated configuration for apps/calendar (fails fast with variable names, never values). */
export const env = () => getEnv('calendar');
