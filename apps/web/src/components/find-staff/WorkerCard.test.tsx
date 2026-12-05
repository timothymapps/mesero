// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkerCardDto } from '@mesero/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FindStaffFilters } from './FindStaffFilters';
import { WorkerCard } from './WorkerCard';

const offerMocks = vi.hoisted(() => ({ createOfferAction: vi.fn() }));
vi.mock('components/offers/owner-actions', () => ({ createOfferAction: offerMocks.createOfferAction }));

const base: WorkerCardDto = {
  userId: 'u1',
  firstName: 'Ana',
  lastInitial: 'R',
  photoUrl: null,
  positions: ['SERVER', 'BUSSER'],
  cuisineTypes: [],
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
        values={{ positionCode: 'COOK', townCode: '', minRating: '4', q: 'ana', cuisine: '', day: '2027-03-05', start: '08:00', end: '12:00' }}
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

describe('WorkerCard "Ofrecer turno"', () => {
  beforeEach(() => {
    offerMocks.createOfferAction.mockReset();
    offerMocks.createOfferAction.mockResolvedValue({ ok: true, key: 'offered' });
  });
  afterEach(() => cleanup());

  it('is not shown without an offer prop', () => {
    render(<WorkerCard worker={base} />);
    expect(screen.queryByRole('button', { name: 'Ofrecer turno' })).toBeNull();
  });

  it('lets the owner pick an open posting and offer it to this worker', async () => {
    const user = userEvent.setup();
    render(<WorkerCard worker={base} offer={{ restaurantId: 'r1', postings: [{ id: 'p1', label: 'Cocinero/a · viernes' }, { id: 'p2', label: 'Mesero/a · sábado' }] }} />);
    expect(screen.getByRole('heading', { name: 'Ofrecer turno' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Turno abierto'), 'p2');
    await user.click(screen.getByRole('button', { name: 'Ofrecer turno' }));
    expect(await screen.findByText('Oferta enviada.')).toBeInTheDocument();
    const fd = offerMocks.createOfferAction.mock.calls[0]?.[1] as FormData;
    expect(fd.get('restaurantId')).toBe('r1');
    expect(fd.get('postingId')).toBe('p2');
    expect(fd.get('workerUserId')).toBe('u1');
  });

  it('says so when there are no open postings', () => {
    render(<WorkerCard worker={base} offer={{ restaurantId: 'r1', postings: [] }} />);
    expect(screen.getByText('No tienes turnos abiertos para ofrecer.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ofrecer turno' })).toBeNull();
  });
});

describe('WorkerCard photo (T1101)', () => {
  afterEach(() => cleanup());

  it('shows the photo when there is one and initials when there is not', () => {
    const { rerender } = render(<WorkerCard worker={{ ...base, photoUrl: 'https://blob.example.com/photos/ana.webp' }} />);
    expect(screen.getByRole('img', { name: 'Ana R.' })).toHaveAttribute('src', 'https://blob.example.com/photos/ana.webp');
    rerender(<WorkerCard worker={{ ...base, photoUrl: null }} />);
    expect(screen.getByRole('img', { name: 'Ana R.' })).toHaveTextContent('AR');
  });
});
