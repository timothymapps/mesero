// Marketplace's event bus (T609). EVENT_BUS=memory (dev/tests, and until G3) or qstash (deployed).
import { InMemoryBus, QStashBus, type EventBus } from '@mesero/events';
import type { EventType } from '@mesero/contracts';

type Consumer = 'core' | 'payments' | 'notifications';

/** Who receives each Marketplace event (MIGRATION_PLAN Appendix B). */
export const MARKETPLACE_EVENT_ROUTES: Partial<Record<EventType, readonly Consumer[]>> = {
  'marketplace.posting.created': ['notifications'],
  'marketplace.posting.filled': ['notifications'],
  'marketplace.posting.cancelled': ['notifications'],
  'marketplace.offer.created': ['notifications'],
  'marketplace.offer.accepted': ['notifications'],
  'marketplace.offer.declined': ['notifications'],
  'marketplace.offer.expired': ['notifications'],
  'marketplace.match.created': ['notifications'],
  'marketplace.match.confirmed': ['core', 'notifications'],
  'marketplace.match.failed': ['notifications'],
  'marketplace.match.completed': ['payments', 'notifications'],
  /** Ids and flags only; Core keeps worker_profile_ref for the sidebar (T1208). */
  'marketplace.profile.updated': ['core'],
};

export interface BusConfig {
  EVENT_BUS: 'qstash' | 'memory';
  QSTASH_TOKEN?: string;
  /** QStash API base URL (local relay in dev); default https://qstash.upstash.io. */
  QSTASH_URL?: string;
  CORE_URL?: string;
  PAYMENTS_URL?: string;
  NOTIFICATIONS_URL?: string;
}

const CONSUMER_URL: Record<Consumer, keyof BusConfig> = {
  core: 'CORE_URL',
  payments: 'PAYMENTS_URL',
  notifications: 'NOTIFICATIONS_URL',
};

/** QStash destinations per event type. Consumers without a configured URL are skipped (not deployed yet). */
export function qstashRoutes(cfg: BusConfig) {
  const routes: Partial<Record<EventType, { name: string; url: string }[]>> = {};
  for (const [type, consumers] of Object.entries(MARKETPLACE_EVENT_ROUTES) as [EventType, readonly Consumer[]][]) {
    routes[type] = consumers.flatMap((name) => {
      const base = cfg[CONSUMER_URL[name]] as string | undefined;
      return base ? [{ name, url: `${base.replace(/\/$/, '')}/api/internal/events` }] : [];
    });
  }
  return routes;
}

const globalBus = globalThis as unknown as { __marketplaceMemoryBus?: InMemoryBus };

export function createBus(cfg: BusConfig): EventBus {
  if (cfg.EVENT_BUS === 'memory') return (globalBus.__marketplaceMemoryBus ??= new InMemoryBus());
  if (!cfg.QSTASH_TOKEN) throw new Error('QSTASH_TOKEN is required when EVENT_BUS=qstash');
  return new QStashBus({ token: cfg.QSTASH_TOKEN, routes: qstashRoutes(cfg), baseUrl: cfg.QSTASH_URL });
}
