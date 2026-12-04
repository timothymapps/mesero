// Vercel project config (T903): region, schedules. Shared across apps in packages/deploy-config; see docs/deploy.md.
// Relative import on purpose: vercel.ts is evaluated at build time, outside the app bundle.
import { vercelConfig } from '../../packages/deploy-config/src/schedules.ts';

export const config = vercelConfig('notifications', process.env);
