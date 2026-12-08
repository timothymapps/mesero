// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GapsView } from './GapsView';
import type { GapDay } from './group';

const days: GapDay[] = [
  {
    date: '2026-12-07',
    items: [
      {
        id: 'g1',
        startAt: '2026-12-08T02:00:00.000Z',
        endAt: '2026-12-08T06:00:00.000Z',
        positionCode: 'SERVER',
        positionName: 'Mesero de salón',
      },
    ],
  },
];

describe('GapsView', () => {
  afterEach(() => cleanup());

  it('renders each open shift with its time range and position, under its day', () => {
    render(<GapsView restaurantId="r1" weekStart="2026-12-07" currentWeekStart="2026-12-07" days={days} />);
    expect(screen.getByRole('heading', { name: 'Turnos abiertos', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /lunes/i, level: 2 })).toBeInTheDocument();
    expect(screen.getByText('Mesero de salón')).toBeInTheDocument();
    expect(screen.getByText('(SERVER)')).toBeInTheDocument();
  });

  it('shows the empty message when there are no gaps', () => {
    render(<GapsView restaurantId="r1" weekStart="2026-12-07" currentWeekStart="2026-12-07" days={[]} />);
    expect(screen.getByText('No hay turnos abiertos esta semana.')).toBeInTheDocument();
  });

  it('links the previous and next week with ?week=', () => {
    render(<GapsView restaurantId="r1" weekStart="2026-12-07" currentWeekStart="2026-12-07" days={[]} />);
    expect(screen.getByRole('link', { name: 'Semana anterior' })).toHaveAttribute('href', '/schedule/r1/gaps?week=2026-11-30');
    expect(screen.getByRole('link', { name: 'Semana siguiente' })).toHaveAttribute('href', '/schedule/r1/gaps?week=2026-12-14');
  });

  it('links to Cubrir turnos (the suggestions page) for the restaurant', () => {
    render(<GapsView restaurantId="r1" weekStart="2026-12-07" currentWeekStart="2026-12-07" days={days} />);
    expect(screen.getByRole('link', { name: 'Cubrir turnos' })).toHaveAttribute('href', '/fill-gaps/r1');
  });
});
