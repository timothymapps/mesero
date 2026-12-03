// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HoursView } from './HoursView';

describe('HoursView', () => {
  afterEach(() => cleanup());

  it('renders one row per staff member with formatted hours', () => {
    render(
      <HoursView
        restaurantId="r1"
        weekStart="2026-12-07"
        currentWeekStart="2026-12-07"
        rows={[
          { staffId: 's1', name: 'Ana', minutes: 1950 },
          { staffId: 's2', name: 'Luis', minutes: 0 },
        ]}
      />,
    );
    const ana = screen.getByText('Ana').closest('tr');
    const luis = screen.getByText('Luis').closest('tr');
    if (!ana || !luis) throw new Error('missing row');
    expect(within(ana).getByText('32 h 30 min')).toBeInTheDocument();
    expect(within(luis).getByText('0 h')).toBeInTheDocument();
  });

  it('shows the empty message with no rows', () => {
    render(<HoursView restaurantId="r1" weekStart="2026-12-07" currentWeekStart="2026-12-07" rows={[]} />);
    expect(screen.getByText('No hay personal con horas esta semana.')).toBeInTheDocument();
  });
});
