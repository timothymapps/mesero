// Core's event bus (T211). EVENT_BUS=memory (dev/tests, and until G3) or qstash (deployed).
import { InMemoryBus, QStashBus, type EventBus } from '@mesero/events';
import type { EventType } from '@mesero/contracts';

type Consumer = 'marketplace' | 'workforce' | 'calendar' | 'notifications';

/**
 * Who receives each Core event (MIGRATION_PLAN Appendix B).
 * `core.user.phone_verified` goes to Notifications ONLY (the one sanctioned phone copy outside Core).
 * Contact grant events are audit-only: written to the outbox, delivered to nobody.
 */
export const CORE_EVENT_ROUTES: Partial<Record<EventType, readonly Consumer[]>> = {
  'core.restaurant.updated': ['marketplace', 'calendar'], // Calendar: restaurant name for the worker's feed
  'core.membership.activated': ['workforce', 'notifications'],
  'core.membership.ended': ['workforce', 'notifications'],
  'core.user.phone_verified': ['notifications'],
};

export interface BusConfig {
  EVENT_BUS: 'qstash' | 'memory';
  QSTASH_TOKEN?: string;
  /** QStash API base URL (local relay in dev); default https://qstash.upstash.io. */
  QSTASH_URL?: string;
  MARKETPLACE_URL?: string;
  WORKFORCE_URL?: string;
  CALENDAR_URL?: string;
  NOTIFICATIONS_URL?: string;
}

const CONSUMER_URL: Record<Consumer, keyof BusConfig> = {
  marketplace: 'MARKETPLACE_URL',
  workforce: 'WORKFORCE_URL',
  calendar: 'CALENDAR_URL',
  notifications: 'NOTIFICATIONS_URL',
};

/** QStash destinations per event type. Consumers without a configured URL are skipped (not deployed yet). */
export function qstashRoutes(cfg: BusConfig) {
  const routes: Partial<Record<EventType, { name: string; url: string }[]>> = {};
  for (const [type, consumers] of Object.entries(CORE_EVENT_ROUTES) as [EventType, readonly Consumer[]][]) {
    routes[type] = consumers.flatMap((name) => {
      const base = cfg[CONSUMER_URL[name]] as string | undefined;
      return base ? [{ name, url: `${base.replace(/\/$/, '')}/api/internal/events` }] : [];
    });
  }
  return routes;
}

const globalBus = globalThis as unknown as { __coreMemoryBus?: InMemoryBus };

export function createBus(cfg: BusConfig): EventBus {
  if (cfg.EVENT_BUS === 'memory') return (globalBus.__coreMemoryBus ??= new InMemoryBus());
  if (!cfg.QSTASH_TOKEN) throw new Error('QSTASH_TOKEN is required when EVENT_BUS=qstash');
  return new QStashBus({ token: cfg.QSTASH_TOKEN, routes: qstashRoutes(cfg), baseUrl: cfg.QSTASH_URL });
}
