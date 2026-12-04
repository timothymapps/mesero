// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Agenda } from './Agenda';
import type { SchedulerProps, SchedulerShift } from './types';

afterEach(cleanup);

// Puerto Rico is UTC-4 all year. Week of Mon 2027-03-01 to Sun 2027-03-07.
const shifts: SchedulerShift[] = [
  // Fri 5 (local): Marta 08:00–12:00 draft, open 12:00–16:00, Luis 14:00–18:00 conflict, Ana 18:00–02:00 overnight.
  { id: 'draft', resourceId: 'p2', start: '2027-03-05T12:00:00Z', end: '2027-03-05T16:00:00Z', label: 'Anfitrión', tone: 'draft', version: 1 },
  { id: 'open', resourceId: null, start: '2027-03-05T16:00:00Z', end: '2027-03-05T20:00:00Z', label: 'Barra', tone: 'open', version: 1 },
  {
    id: 'conflict',
    resourceId: 'p1',
    start: '2027-03-05T18:00:00Z',
    end: '2027-03-05T22:00:00Z',
    label: 'Cocina',
    tone: 'conflict',
    version: 1,
    meta: { conflictReason: 'Se superpone con un turno publicado' },
  },
  { id: 'night', resourceId: 'p0', start: '2027-03-05T22:00:00Z', end: '2027-03-06T06:00:00Z', label: 'Mesero', tone: 'default', version: 1 },
  // Sat 6: Marta 12:00–16:00, read-only.
  { id: 'ro', resourceId: 'p2', start: '2027-03-06T16:00:00Z', end: '2027-03-06T20:00:00Z', label: 'Mesero', tone: 'gig', readOnly: true, version: 1 },
  // Mon 1: Ana 18:00–22:00, cancelled.
  { id: 'cancel', resourceId: 'p0', start: '2027-03-01T22:00:00Z', end: '2027-03-02T02:00:00Z', label: 'Mesero', tone: 'cancelled', version: 1 },
  // Outside the view (Mon 8): must not appear.
  { id: 'next', resourceId: 'p0', start: '2027-03-08T16:00:00Z', end: '2027-03-08T20:00:00Z', label: 'Mesero', tone: 'default', version: 1 },
];

const base: SchedulerProps = {
  timezone: 'America/Puerto_Rico',
  view: 'week',
  date: '2027-03-04',
  resources: [
    { id: 'p0', label: 'Ana' },
    { id: 'p1', label: 'Luis' },
    { id: 'p2', label: 'Marta' },
  ],
  shifts,
  onCreate: async () => undefined,
  onMove: async () => undefined,
  onResize: async () => undefined,
  onSelect: () => undefined,
  dayTotals: { '2027-03-05': '24 h' },
};

function dayRegion(heading: string): HTMLElement {
  return screen.getByRole('region', { name: heading });
}

describe('Agenda', () => {
  it('shows one section per day of the week, with Spanish headings', () => {
    render(<Agenda {...base} />);
    const regions = screen.getAllByRole('region').filter((r) => r.querySelector(':scope > h3'));
    expect(screen.getByRole('region', { name: 'Horario de turnos' })).toBeInTheDocument();
    expect(regions.map((r) => r.querySelector('h3')?.textContent)).toEqual([
      'lun 1',
      'mar 2',
      'mié 3',
      'jue 4',
      'vie 5 24 h',
      'sáb 6',
      'dom 7',
    ]);
  });

  it('groups by local day and lists an overnight shift once, under the day it starts', () => {
    render(<Agenda {...base} />);
    expect(screen.getAllByText('6 p. m.–2 a. m.')).toHaveLength(1); // Fri overnight, listed once
    expect(within(dayRegion('lun 1')).getByText('6–10 p. m.')).toBeInTheDocument();
    expect(within(dayRegion('sáb 6')).queryByText('6 p. m.–2 a. m.')).toBeNull();
    const fri = within(dayRegion('vie 5 24 h')).getAllByRole('listitem');
    expect(fri.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Anfitrión'),
      expect.stringContaining('Barra'),
      expect.stringContaining('Cocina'),
      expect.stringContaining('Mesero'),
    ]);
    const sat = within(dayRegion('sáb 6')).getAllByRole('listitem');
    expect(sat).toHaveLength(1);
    expect(screen.queryByText('Se superpone')).toBeNull();
  });

  it('orders shifts by start time and shows the short es-PR time range (T1203)', () => {
    render(<Agenda {...base} />);
    const fri = within(dayRegion('vie 5 24 h')).getAllByRole('listitem');
    const nbsp = String.fromCharCode(160);
    expect(fri.map((li) => li.querySelector('.msu-agenda-time')?.textContent?.replaceAll(nbsp, ' '))).toEqual([
      '8 a. m.–12 p. m.',
      '12–4 p. m.',
      '2–6 p. m.',
      '6 p. m.–2 a. m.',
    ]);
  });

  it('with statusOf, shows the same text status pills as the week view and marks the selected shift (T1203)', () => {
    render(
      <Agenda
        {...base}
        statusOf={(s) => (s.tone === 'open' ? { kind: 'open', label: 'Abierto' } : { kind: 'confirmed', label: 'Confirmado' })}
        selectedId="open"
      />,
    );
    const fri = within(dayRegion('vie 5 24 h'));
    expect(fri.getByText('Abierto')).toHaveClass('msu-pill', 'msu-pill-open');
    expect(fri.queryByText('abierto')).toBeNull(); // the tone tag gives way to the pill
    expect(fri.getByText('conflicto')).toBeInTheDocument(); // a conflict keeps its text label
    const open = screen.getByRole('button', { name: /Barra.*Abierto/ });
    expect(open).toHaveAttribute('aria-current', 'true');
    expect(open).toHaveClass('msu-wcard-selected');
  });

  it('shows the day total from dayTotals in the heading', () => {
    render(<Agenda {...base} />);
    expect(within(dayRegion('vie 5 24 h')).getByText('24 h')).toBeInTheDocument();
  });

  it('names open shifts "Turnos abiertos" and people by their resource label', () => {
    render(<Agenda {...base} />);
    expect(screen.getByRole('button', { name: /Barra.*Turnos abiertos/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Anfitrión.*Marta/ })).toBeInTheDocument();
  });

  it('shows tone tags, the read-only tag and the conflict reason', () => {
    render(<Agenda {...base} />);
    const fri = within(dayRegion('vie 5 24 h'));
    expect(fri.getByText('borrador')).toBeInTheDocument();
    expect(fri.getByText('abierto')).toBeInTheDocument();
    expect(fri.getByText('conflicto')).toBeInTheDocument();
    expect(fri.getByText('motivo: Se superpone con un turno publicado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mesero.*gig.*solo lectura/ })).toBeInTheDocument();
    expect(screen.getByText('cancelado')).toBeInTheDocument();
  });

  it('shows "Sin turnos" for days without shifts', () => {
    render(<Agenda {...base} />);
    expect(within(dayRegion('mar 2')).getByText('Sin turnos')).toBeInTheDocument();
    expect(screen.getAllByText('Sin turnos')).toHaveLength(4); // Tue, Wed, Thu, Sun
  });

  it('calls onSelect with the shift id on click, including read-only shifts', async () => {
    const onSelect = vi.fn();
    render(<Agenda {...base} onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: /Cocina/ }));
    expect(onSelect).toHaveBeenLastCalledWith('conflict');
    await userEvent.click(screen.getByRole('button', { name: /solo lectura/ }));
    expect(onSelect).toHaveBeenLastCalledWith('ro');
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('has no axe violations', async () => {
    const { container } = render(<Agenda {...base} />);
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
