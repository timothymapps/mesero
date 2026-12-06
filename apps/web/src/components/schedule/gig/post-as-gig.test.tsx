// @vitest-environment jsdom
// T1505 "Publicar como gig": which shifts can be posted, the reusable route, the default rate, and the shift editor's
// entry points (button on an open schedule shift, the Sugeridos link reused, a posted gig managed in Ofertas).
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShiftEditor } from '../board/ShiftEditor';
import { canPostAsGig, centsToDollarInput, isPostedGig, postAsGigHref, suggestedRateCents } from './post-as-gig';

const g = esPR.gigFromShift;
const R = 'r1';
const NOW = new Date('2027-03-01T12:00:00.000Z');
const open: ShiftDto = {
  id: '00000000-0000-4000-8000-0000000000f1',
  restaurantId: R,
  staffId: null,
  userId: null,
  staffName: null,
  positionId: 'pos-busser',
  positionCode: 'BUSSER',
  startAt: '2030-03-06T21:00:00.000Z',
  endAt: '2030-03-07T03:00:00.000Z',
  status: 'PUBLISHED',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
};

describe('post-as-gig helpers', () => {
  it('only an open, unstaffed schedule shift that has not started can be posted', () => {
    expect(canPostAsGig(open, NOW)).toBe(true);
    expect(canPostAsGig({ ...open, status: 'DRAFT' }, NOW)).toBe(true);
    expect(canPostAsGig({ ...open, staffId: 'stf' }, NOW)).toBe(false);
    expect(canPostAsGig({ ...open, source: 'GIG' }, NOW)).toBe(false);
    expect(canPostAsGig({ ...open, status: 'CANCELLED' }, NOW)).toBe(false);
    expect(canPostAsGig({ ...open, startAt: '2027-03-01T11:00:00.000Z' }, NOW)).toBe(false);
  });

  it('a posted gig is an unbooked GIG shift', () => {
    expect(isPostedGig({ ...open, source: 'GIG' })).toBe(true);
    expect(isPostedGig({ ...open, source: 'GIG', staffId: 'booking', status: 'ASSIGNED' })).toBe(false);
    expect(isPostedGig(open)).toBe(false);
  });

  it('the reusable route carries the restaurant and the shift', () => {
    expect(postAsGigHref(R, open.id)).toBe(`/offers/r1?shift=${open.id}`);
  });

  it('the default rate is the newest posting of that position, else the newest posting, else none', () => {
    const p = (positionCode: string, hourlyRateCents: number, startAt: string) => ({ positionCode: positionCode as 'SERVER', hourlyRateCents, startAt });
    const list = [p('SERVER', 1800, '2027-02-01T00:00:00Z'), p('BUSSER', 1400, '2027-01-01T00:00:00Z'), p('BUSSER', 1500, '2027-02-10T00:00:00Z')];
    expect(suggestedRateCents(list, 'BUSSER')).toBe(1500);
    expect(suggestedRateCents(list, 'COOK')).toBe(1500);
    expect(suggestedRateCents([], 'COOK')).toBeNull();
    expect(centsToDollarInput(1505)).toBe('15.05');
  });
});

describe('ShiftEditor "Publicar como gig" (T1505)', () => {
  const positions: PositionDto[] = [{ id: 'pos-busser', restaurantId: R, code: 'BUSSER', name: 'Ayudante de mesa', archived: false }];
  const staff: StaffDto[] = [{ staffId: 'ana', userId: 'u-ana', displayName: 'Ana Rivera', engagement: 'PERMANENT', status: 'ACTIVE' }];
  const initial = { date: '2030-03-06', start: '17:00', end: '23:00', positionId: 'pos-busser', resourceId: null };
  const renderEditor = (shift: ShiftDto) =>
    render(
      <ShiftEditor
        shift={shift}
        initial={initial}
        positions={positions}
        staff={staff}
        minDate="2030-03-04"
        maxDate="2030-03-10"
        busy={false}
        error={null}
        onSubmit={() => undefined}
        onCancelShift={() => undefined}
        onClose={() => undefined}
        suggestions={{ shifts: [], weekStart: '2030-03-04', availability: { people: {}, timeOff: [] }, profiles: {} }}
        gigHref={`/fill-gaps/${R}`}
      />,
    );

  // Pin "now" (NOW, before the shift's 2030 start) so "postable" does not depend on the real clock.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('an open schedule shift links to the confirmation page; the Sugeridos gig link goes there too', () => {
    renderEditor(open);
    // Two links to the same page: the editor's box and the Sugeridos prompt ("¿Nadie del equipo puede? Publicar como gig").
    const links = screen.getAllByRole('link', { name: g.editorButton });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute('href', postAsGigHref(R, open.id));
    expect(screen.getByRole('button', { name: esPR.owner.schedule.cancelShift })).toBeInTheDocument();
  });

  it('a staffed shift has no "Publicar como gig"', () => {
    renderEditor({ ...open, staffId: 'ana', staffName: 'Ana Rivera', status: 'ASSIGNED' });
    expect(screen.queryByRole('link', { name: g.editorButton })).not.toBeInTheDocument();
  });

  it('a posted, unbooked gig points to Ofertas: no cancel button, no assignee change', () => {
    renderEditor({ ...open, source: 'GIG', hourlyRateCents: 1500 });
    expect(screen.queryByRole('link', { name: g.editorButton })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: g.postedLink })).toHaveAttribute('href', `/offers/${R}`);
    expect(screen.queryByRole('button', { name: esPR.owner.schedule.cancelShift })).not.toBeInTheDocument();
    expect(screen.getByLabelText(esPR.owner.schedule.assigneeLabel)).toBeDisabled();
  });
});
