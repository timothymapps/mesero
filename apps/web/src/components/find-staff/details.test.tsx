// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { WorkerCardDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerCardDetailEntry } from './details';

vi.mock('components/offers/OfferWorkerControl', () => ({ OfferWorkerControl: () => null }));

const worker = (over: Partial<WorkerCardDto> = {}): WorkerCardDto => ({
  userId: 'w1',
  firstName: 'Ana',
  lastInitial: 'R',
  photoUrl: null,
  positions: ['SERVER'],
  cuisineTypes: [],
  townCodes: ['SAN_JUAN'],
  ratingAvg: null,
  ratingCount: 0,
  phoneVerified: true,
  ...over,
});

describe('workerCardDetailEntry: the bio on the sheet (T1705)', () => {
  afterEach(() => cleanup());

  it('shows the worker "Sobre mí" as written', () => {
    const entry = workerCardDetailEntry(worker({ bio: 'Cocino y sirvo; hablo inglés.' }));
    render(<>{entry.content}</>);
    expect(screen.getByText('Cocino y sirvo; hablo inglés.')).toBeInTheDocument();
  });

  it('shows no bio section when the worker has none', () => {
    const entry = workerCardDetailEntry(worker({ bio: null }));
    render(<>{entry.content}</>);
    expect(screen.queryByText('Sobre mí')).toBeNull();
  });
});
