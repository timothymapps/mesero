import { InMemoryBus } from '@mesero/events';
import { describe, expect, it } from 'vitest';
import { createBus, MARKETPLACE_EVENT_ROUTES, qstashRoutes } from './bus';

describe('marketplace bus', () => {
  it('match.confirmed reaches Core (BOOKING grant); match.completed reaches Payments (Appendix B)', () => {
    expect(MARKETPLACE_EVENT_ROUTES['marketplace.match.confirmed']).toEqual(['core', 'notifications']);
    expect(MARKETPLACE_EVENT_ROUTES['marketplace.match.completed']).toEqual(['payments', 'notifications']);
    expect(MARKETPLACE_EVENT_ROUTES['marketplace.offer.created']).toEqual(['notifications']);
  });

  it('profile.updated reaches Core only (T1208)', () => {
    expect(MARKETPLACE_EVENT_ROUTES['marketplace.profile.updated']).toEqual(['core']);
    const routes = qstashRoutes({ EVENT_BUS: 'qstash', CORE_URL: 'https://core.example', NOTIFICATIONS_URL: 'https://n.example', PAYMENTS_URL: 'https://p.example' });
    expect(routes['marketplace.profile.updated']).toEqual([{ name: 'core', url: 'https://core.example/api/internal/events' }]);
  });

  it('skips consumers without a URL and normalises trailing slashes', () => {
    const routes = qstashRoutes({ EVENT_BUS: 'qstash', CORE_URL: 'https://core.example/' });
    expect(routes['marketplace.match.confirmed']).toEqual([{ name: 'core', url: 'https://core.example/api/internal/events' }]);
    expect(routes['marketplace.offer.created']).toEqual([]);
  });

  it('memory bus is a singleton; qstash without a token refuses to start', () => {
    expect(createBus({ EVENT_BUS: 'memory' })).toBeInstanceOf(InMemoryBus);
    expect(createBus({ EVENT_BUS: 'memory' })).toBe(createBus({ EVENT_BUS: 'memory' }));
    expect(() => createBus({ EVENT_BUS: 'qstash' })).toThrow(/QSTASH_TOKEN/);
  });
});
