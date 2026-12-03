// Vercel project config, evaluated at build time (replaces vercel.json so the drain schedule can come from env).
import type { VercelConfig } from '@vercel/config/v1';
import { crons } from './src/config/cron';

export const config: VercelConfig = {
  crons: crons(process.env),
};
