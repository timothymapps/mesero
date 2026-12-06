// Workforce's event bus. EVENT_BUS=memory (dev/tests, and until G3) or qstash (deployed).
import { InMemoryBus, QStashBus, type EventBus } from '@mesero/events';
import type { EventType } from '@mesero/contracts';

type Consumer = 'calendar' | 'marketplace' | 'notifications';

/** Who receives each Workforce event (MIGRATION_PLAN Appendix B). */
export const WORKFORCE_EVENT_ROUTES: Partial<Record<EventType, readonly Consumer[]>> = {
  'workforce.shift.published': ['calendar', 'marketplace', 'notifications'],
  'workforce.shift.assigned': ['calendar', 'marketplace', 'notifications'],
  'workforce.shift.changed': ['calendar', 'marketplace', 'notifications'],
  'workforce.shift.cancelled': ['calendar', 'marketplace', 'notifications'],
  // T1604: time-off and swap requests tell only Notifications (owners, requester, swap colleague).
  'workforce.time_off.requested': ['notifications'],
  'workforce.time_off.approved': ['notifications'],
  'workforce.time_off.rejected': ['notifications'],
  'workforce.time_off.cancelled': ['notifications'],
  'workforce.swap.requested': ['notifications'],
  'workforce.swap.approved': ['notifications'],
  'workforce.swap.rejected': ['notifications'],
  'workforce.swap.cancelled': ['notifications'],
};

export interface BusConfig {
  EVENT_BUS: 'qstash' | 'memory';
  QSTASH_TOKEN?: string;
  /** QStash API base URL (local relay in dev); default https://qstash.upstash.io. */
  QSTASH_URL?: string;
  CALENDAR_URL?: string;
  MARKETPLACE_URL?: string;
  NOTIFICATIONS_URL?: string;
}

const CONSUMER_URL: Record<Consumer, keyof BusConfig> = {
  calendar: 'CALENDAR_URL',
  marketplace: 'MARKETPLACE_URL',
  notifications: 'NOTIFICATIONS_URL',
};

/** QStash destinations per event type. Consumers without a configured URL are skipped (not deployed yet). */
export function qstashRoutes(cfg: BusConfig) {
  const routes: Partial<Record<EventType, { name: string; url: string }[]>> = {};
  for (const [type, consumers] of Object.entries(WORKFORCE_EVENT_ROUTES) as [EventType, readonly Consumer[]][]) {
    routes[type] = consumers.flatMap((name) => {
      const base = cfg[CONSUMER_URL[name]] as string | undefined;
      return base ? [{ name, url: `${base.replace(/\/$/, '')}/api/internal/events` }] : [];
    });
  }
  return routes;
}

const globalBus = globalThis as unknown as { __workforceMemoryBus?: InMemoryBus };

export function createBus(cfg: BusConfig): EventBus {
  if (cfg.EVENT_BUS === 'memory') return (globalBus.__workforceMemoryBus ??= new InMemoryBus());
  if (!cfg.QSTASH_TOKEN) throw new Error('QSTASH_TOKEN is required when EVENT_BUS=qstash');
  return new QStashBus({ token: cfg.QSTASH_TOKEN, routes: qstashRoutes(cfg), baseUrl: cfg.QSTASH_URL });
}
