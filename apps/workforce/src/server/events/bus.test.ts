import { describe, expect, it } from 'vitest';
import { InMemoryBus } from '@mesero/events';
import { createBus, qstashRoutes, WORKFORCE_EVENT_ROUTES } from './bus';

describe('workforce bus', () => {
  it('routes every shift event to Calendar, Marketplace and Notifications (Appendix B)', () => {
    for (const t of ['published', 'assigned', 'changed', 'cancelled'] as const) {
      expect(WORKFORCE_EVENT_ROUTES[`workforce.shift.${t}`]).toEqual(['calendar', 'marketplace', 'notifications']);
    }
  });

  it('skips consumers without a configured URL and normalises trailing slashes', () => {
    const routes = qstashRoutes({ EVENT_BUS: 'qstash', CALENDAR_URL: 'https://cal.example/' });
    expect(routes['workforce.shift.assigned']).toEqual([{ name: 'calendar', url: 'https://cal.example/api/internal/events' }]);
  });

  it('memory bus is a process singleton; qstash without a token refuses to start', () => {
    expect(createBus({ EVENT_BUS: 'memory' })).toBeInstanceOf(InMemoryBus);
    expect(createBus({ EVENT_BUS: 'memory' })).toBe(createBus({ EVENT_BUS: 'memory' }));
    expect(() => createBus({ EVENT_BUS: 'qstash' })).toThrow(/QSTASH_TOKEN/);
  });
});
