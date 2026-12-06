// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ForYouLoading from './(dashboard)/for-you/loading';
import MeLoading from './(dashboard)/me/loading';
import ScheduleLoading from './(dashboard)/schedule/[restaurantId]/loading';
import RequestsLoading from './(dashboard)/schedule/[restaurantId]/requests/loading';
import TeamLoading from './(dashboard)/team/[restaurantId]/loading';
import GigsLoading from './(public)/gigs/loading';

// Every route-level loading.tsx (T1812) shows a busy status with the es-PR label and a pulsing placeholder.
describe('route loading states (T1812)', () => {
  afterEach(() => cleanup());

  it.each([
    ['gig board', GigsLoading],
    ['para ti', ForYouLoading],
    ['horario', ScheduleLoading],
    ['solicitudes del personal', RequestsLoading],
    ['equipo', TeamLoading],
    ['me', MeLoading],
  ])('%s renders a busy status with a label and skeleton blocks', (_name, Loading) => {
    const { container } = render(<Loading />);
    const status = screen.getByRole('status', { name: 'Cargando…' });
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });
});
