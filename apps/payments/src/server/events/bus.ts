// Payments' event bus (T803). EVENT_BUS=memory (dev/tests, and until G3) or qstash (deployed).
import { InMemoryBus, QStashBus, type EventBus } from '@mesero/events';
import type { EventType } from '@mesero/contracts';

type Consumer = 'marketplace' | 'notifications';

/** Who receives each Payments event (MIGRATION_PLAN Appendix B, docs/payments.md §9). */
export const PAYMENTS_EVENT_ROUTES: Partial<Record<EventType, readonly Consumer[]>> = {
  'payments.charge.succeeded': ['marketplace', 'notifications'],
  'payments.charge.failed': ['marketplace', 'notifications'],
  'payments.payout.created': ['marketplace', 'notifications'],
};

export interface BusConfig {
  EVENT_BUS: 'qstash' | 'memory';
  QSTASH_TOKEN?: string;
  /** QStash API base URL (local relay in dev); default https://qstash.upstash.io. */
  QSTASH_URL?: string;
  MARKETPLACE_URL?: string;
  NOTIFICATIONS_URL?: string;
}

const CONSUMER_URL: Record<Consumer, 'MARKETPLACE_URL' | 'NOTIFICATIONS_URL'> = {
  marketplace: 'MARKETPLACE_URL',
  notifications: 'NOTIFICATIONS_URL',
};

/** QStash destinations per event type. Consumers without a configured URL are skipped (not deployed yet). */
export function qstashRoutes(cfg: BusConfig) {
  const routes: Partial<Record<EventType, { name: string; url: string }[]>> = {};
  for (const [type, consumers] of Object.entries(PAYMENTS_EVENT_ROUTES) as [EventType, readonly Consumer[]][]) {
    routes[type] = consumers.flatMap((name) => {
      const base = cfg[CONSUMER_URL[name]];
      return base ? [{ name, url: `${base.replace(/\/$/, '')}/api/internal/events` }] : [];
    });
  }
  return routes;
}

const globalBus = globalThis as unknown as { __paymentsMemoryBus?: InMemoryBus };

export function createBus(cfg: BusConfig): EventBus {
  if (cfg.EVENT_BUS === 'memory') return (globalBus.__paymentsMemoryBus ??= new InMemoryBus());
  if (!cfg.QSTASH_TOKEN) throw new Error('QSTASH_TOKEN is required when EVENT_BUS=qstash');
  return new QStashBus({ token: cfg.QSTASH_TOKEN, routes: qstashRoutes(cfg), baseUrl: cfg.QSTASH_URL });
}
