import { describe, expect, it } from 'vitest';
import { CALENDAR_EVENT_ROUTES, qstashRoutes } from './bus';

describe('calendar bus', () => {
  it('routes per Appendix B: availability to Marketplace only, occupancy to Workforce, conflicts also notify', () => {
    expect(CALENDAR_EVENT_ROUTES['calendar.availability.updated']).toEqual(['marketplace']);
    expect(CALENDAR_EVENT_ROUTES['calendar.occupancy.reserved']).toEqual(['workforce']);
    expect(CALENDAR_EVENT_ROUTES['calendar.occupancy.released']).toEqual(['workforce']);
    expect(CALENDAR_EVENT_ROUTES['calendar.occupancy.conflict']).toEqual(['workforce', 'notifications']);
  });

  it('skips consumers without a URL', () => {
    const routes = qstashRoutes({ EVENT_BUS: 'qstash', WORKFORCE_URL: 'https://wf.example' });
    expect(routes['calendar.availability.updated']).toEqual([]);
    expect(routes['calendar.occupancy.conflict']).toEqual([{ name: 'workforce', url: 'https://wf.example/api/internal/events' }]);
  });
});
