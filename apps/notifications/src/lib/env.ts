import { getEnv } from '@mesero/env';

/** Validated configuration for apps/notifications (fails fast with variable names, never values). */
export const env = () => getEnv('notifications');
