// @vitest-environment jsdom
// T1604: availability cues in the hourly view (Scheduler) and the mobile agenda. Same cues as the Semana grid (T1600):
// shading only when available, and the text is always shown, so colour is never the only signal. Additive optional
// props (cellNotes, rowNotes) only; the frozen props keep their meaning.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { Agenda } from './Agenda';
import { Scheduler } from './Scheduler';
import type { SchedulerProps, SchedulerShift } from './types';

afterEach(cleanup);

const noop = async () => undefined;
const resources = [
  { id: 'p0', label: 'Ana' },
  { id: 'p1', label: 'Luis' },
];
// Week of Mon 2027-03-01. Ana works Fri 5 (local) 10:00–16:00.
const shifts: SchedulerShift[] = [
  { id: 'ana-fri', resourceId: 'p0', start: '2027-03-05T14:00:00Z', end: '2027-03-05T20:00:00Z', label: 'Mesero', tone: 'default', version: 1 },
];
const cellNotes: SchedulerProps['cellNotes'] = {
  p0: {
    '2027-03-05': { available: true, text: 'Disponible 4:00–12:00 a. m.' },
    '2027-03-06': { available: false, text: 'No disponible' },
  },
  p1: { '2027-03-05': { available: true, text: 'Disponible todo el día' } },
};
const rowNotes = { p1: 'Sin disponibilidad compartida' };

function props(over: Partial<SchedulerProps> = {}): SchedulerProps {
  return {
    timezone: 'America/Puerto_Rico',
    view: 'week',
    date: '2027-03-04',
    resources,
    shifts,
    onCreate: noop,
    onMove: noop,
    onResize: noop,
    onSelect: () => undefined,
    ...over,
  };
}

const rowOf = (id: string) => document.querySelector<HTMLElement>(`[role="row"][data-row="${id}"]`)!;

describe('hourly view availability cues (T1604)', () => {
  it('shades the available day of a person and prints the text in that day column', () => {
    render(<Scheduler {...props({ cellNotes, rowNotes })} />);
    const ana = rowOf('p0');
    const shaded = ana.querySelector<HTMLElement>('.msu-avail-on[data-date="2027-03-05"]')!;
    expect(shaded).toHaveAttribute('data-available', 'true');
    expect(within(shaded).getByText('Disponible 4:00–12:00 a. m.')).toHaveClass('msu-avail-note');

    const tue = ana.querySelector<HTMLElement>('.msu-avail[data-date="2027-03-06"]')!;
    expect(tue).not.toHaveClass('msu-avail-on');
    expect(tue).toHaveAttribute('data-available', 'false');
    expect(within(tue).getByText('No disponible')).toBeInTheDocument();

    // A day without a note has no cue at all.
    expect(ana.querySelector('.msu-avail[data-date="2027-03-07"]')).toBeNull();
  });

  it('shows the row note with the person (no shading for a person with nothing shared)', () => {
    render(<Scheduler {...props({ cellNotes, rowNotes })} />);
    expect(within(rowOf('p1')).getByRole('rowheader')).toHaveTextContent('Luis');
    expect(within(rowOf('p1')).getByRole('rowheader')).toHaveTextContent('Sin disponibilidad compartida');
    expect(rowOf('p1').querySelector('.msu-avail-on[data-date="2027-03-05"]')).not.toBeNull();
  });

  it('without cues the timeline is unchanged', () => {
    render(<Scheduler {...props()} />);
    expect(document.querySelectorAll('.msu-avail')).toHaveLength(0);
    expect(document.querySelectorAll('.msu-rownote')).toHaveLength(0);
  });

  it('has no axe violations with availability cues', async () => {
    const { container } = render(<Scheduler {...props({ cellNotes, rowNotes })} />);
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});

describe('agenda availability cues (T1604)', () => {
  it('marks the shift card of an available person and prints the cue in the card and in the day list', () => {
    render(<Agenda {...props({ cellNotes, rowNotes })} />);
    const card = screen.getByRole('button', { name: /Mesero, vie .*Ana, Disponible 4:00–12:00 a\. m\./ });
    expect(card).toHaveClass('msu-agenda-avail');
    expect(within(card).getByText('Disponible 4:00–12:00 a. m.')).toHaveClass('msu-agenda-note');

    const friday = screen.getByRole('region', { name: 'vie 5' });
    const list = friday.querySelector<HTMLElement>('.msu-agenda-avail-list')!;
    expect(within(list).getByText('Disponibles')).toBeInTheDocument();
    expect(list).toHaveTextContent('Ana: Disponible 4:00–12:00 a. m.');
    expect(list).toHaveTextContent('Luis: Disponible todo el día');
  });

  it('a day with no available person shows no list, and a saturday with no cue shows none', () => {
    render(<Agenda {...props({ cellNotes, rowNotes })} />);
    const saturday = screen.getByRole('region', { name: 'sáb 6' });
    expect(saturday.querySelector('.msu-agenda-avail-list')).toBeNull();
  });

  it('has no axe violations with availability cues', async () => {
    const { container } = render(<Agenda {...props({ cellNotes, rowNotes })} />);
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});
