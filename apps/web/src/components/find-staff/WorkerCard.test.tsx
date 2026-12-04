// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { WorkerCardDto } from '@mesero/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { FindStaffFilters } from './FindStaffFilters';
import { WorkerCard } from './WorkerCard';

const base: WorkerCardDto = {
  userId: 'u1',
  firstName: 'Ana',
  lastInitial: 'R',
  photoUrl: null,
  positions: ['SERVER', 'BUSSER'],
  townCodes: ['SAN_JUAN', 'BAYAMON'],
  ratingAvg: 4.25,
  ratingCount: 8,
  phoneVerified: true,
};

describe('WorkerCard', () => {
  afterEach(() => cleanup());

  it('shows the name with the last initial, positions, towns, rating and the verified badge', () => {
    render(<WorkerCard worker={base} />);
    expect(screen.getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();
    expect(screen.getByText('Mesero/a, Ayudante de mesero')).toBeInTheDocument();
    expect(screen.getByText('San Juan, Bayamón')).toBeInTheDocument();
    expect(screen.getByText('4.3 (8)')).toBeInTheDocument();
    expect(screen.getByText('Teléfono verificado')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Disponibilidad' })).toBeNull();
  });

  it('shows "Sin calificaciones" for an unrated worker and no badge when the phone is not verified', () => {
    render(<WorkerCard worker={{ ...base, ratingAvg: null, ratingCount: 0, phoneVerified: false }} />);
    expect(screen.getByText('Sin calificaciones')).toBeInTheDocument();
    expect(screen.queryByText('Teléfono verificado')).toBeNull();
  });

  it('lists availability windows in Puerto Rico time only when they are present', () => {
    render(
      <WorkerCard
        worker={{
          ...base,
          availability: { windows: [{ startAt: '2027-03-05T12:00:00.000Z', endAt: '2027-03-05T16:00:00.000Z' }] },
        }}
      />,
    );
    const region = screen.getByRole('region', { name: 'Disponibilidad' });
    const items = within(region).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('8:00');
    expect(items[0]).toHaveTextContent('12:00');
  });

  it('does not show a contact field, only the DTO fields', () => {
    const { container } = render(<WorkerCard worker={base} />);
    expect(container.textContent ?? '').not.toMatch(/@|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/);
  });
});

describe('FindStaffFilters', () => {
  afterEach(() => cleanup());

  it('is a GET form to the page with the typed values as defaults', () => {
    const { container } = render(
      <FindStaffFilters
        action="/find-staff/r1"
        values={{ positionCode: 'COOK', townCode: '', minRating: '4', q: 'ana', day: '2027-03-05', start: '08:00', end: '12:00' }}
      />,
    );
    const form = container.querySelector('form')!;
    expect(form.getAttribute('method')).toBe('get');
    expect(form.getAttribute('action')).toBe('/find-staff/r1');
    expect((container.querySelector('select[name="positionCode"]') as HTMLSelectElement).value).toBe('COOK');
    expect((container.querySelector('select[name="minRating"]') as HTMLSelectElement).value).toBe('4');
    expect((container.querySelector('input[name="q"]') as HTMLInputElement).value).toBe('ana');
    expect((container.querySelector('input[name="day"]') as HTMLInputElement).value).toBe('2027-03-05');
    expect(screen.getByRole('button', { name: 'Buscar' })).toBeInTheDocument();
  });
});
