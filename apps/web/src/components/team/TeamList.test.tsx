// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkerSummaryDto } from '@mesero/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TeamList } from './TeamList';
import type { TeamMemberRow } from './types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
vi.mock('../../actions/hiring', () => ({ setMembershipStatus: vi.fn(), acceptInviteAction: vi.fn() }));
vi.mock('../../actions/contact', () => ({ revealPhoneAction: vi.fn() }));

const members: TeamMemberRow[] = [
  { membershipId: 'm-pending', workerUserId: 'u-pending', name: 'Ana', role: 'STAFF', status: 'PENDING', engagement: 'GIG', phoneVerified: false },
  { membershipId: 'm-active', workerUserId: 'u-active', name: 'Luis', role: 'MANAGER', status: 'ACTIVE', engagement: 'PERMANENT', phoneVerified: true },
  { membershipId: 'm-invited', workerUserId: 'u-invited', name: 'Marta', role: 'STAFF', status: 'INVITED', engagement: 'GIG', phoneVerified: false },
  { membershipId: 'm-ended', workerUserId: 'u-ended', name: 'Pedro', role: 'STAFF', status: 'ENDED', engagement: 'GIG', phoneVerified: true },
  { membershipId: 'm-rejected', workerUserId: 'u-rejected', name: 'Sofía', role: 'STAFF', status: 'REJECTED', engagement: 'GIG', phoneVerified: false },
];

function rowFor(name: string) {
  const item = screen.getByText(name).closest('li');
  if (!item) throw new Error(`no row for ${name}`);
  return within(item);
}

describe('TeamList reveal gating', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders no reveal button when canReveal is false', () => {
    render(<TeamList restaurantId="r1" members={members} canReveal={false} />);
    expect(screen.queryByRole('button', { name: 'Ver teléfono' })).not.toBeInTheDocument();
  });

  it('renders the reveal button only on the ACTIVE row when canReveal is true', () => {
    render(<TeamList restaurantId="r1" members={members} canReveal={true} />);
    const buttons = screen.getAllByRole('button', { name: 'Ver teléfono' });
    expect(buttons).toHaveLength(1);
    expect(rowFor('Luis').getByRole('button', { name: 'Ver teléfono' })).toBeInTheDocument();
    for (const name of ['Ana', 'Marta', 'Pedro', 'Sofía']) {
      expect(rowFor(name).queryByRole('button', { name: 'Ver teléfono' })).not.toBeInTheDocument();
    }
  });
});

describe('TeamList verified badge', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows the badge only for rows whose phone is verified', () => {
    render(<TeamList restaurantId="r1" members={members} canReveal={false} />);
    expect(screen.getAllByText('teléfono verificado ✓')).toHaveLength(2);
    expect(rowFor('Luis').getByText('teléfono verificado ✓')).toBeInTheDocument();
    expect(rowFor('Pedro').getByText('teléfono verificado ✓')).toBeInTheDocument();
    expect(rowFor('Ana').queryByText('teléfono verificado ✓')).not.toBeInTheDocument();
  });
});

describe('TeamList "Ver detalles" (T1702)', () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
  });

  it('every row gets "Ver detalles"; an employee with a worker profile shows it, others the row facts; no phone in the sheet', async () => {
    const user = userEvent.setup();
    const workers = new Map<string, WorkerSummaryDto>([
      [
        'u-active',
        {
          userId: 'u-active',
          firstName: 'Luis',
          lastInitial: 'P',
          photoUrl: 'https://img.test/luis.webp',
          galleryUrls: ['https://img.test/luis-2.webp'],
          positions: ['COOK'],
          cuisineTypes: ['CRIOLLA', 'MARISCOS', 'BAR'],
          ratingAvg: 4.5,
          ratingCount: 3,
        },
      ],
    ]);
    render(<TeamList restaurantId="r1" members={members} canReveal workers={workers} />);
    expect(screen.getAllByRole('button', { name: /^Ver detalles de / })).toHaveLength(members.length);

    await user.click(rowFor('Luis').getByRole('button', { name: 'Ver detalles de Luis' }));
    const dialog = screen.getByRole('dialog', { name: 'Luis' });
    expect(within(dialog).getByRole('img', { name: 'Foto 1 de Luis' })).toHaveAttribute('src', 'https://img.test/luis.webp');
    expect(within(dialog).getByText('Bar y coctelería')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Ver teléfono' })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }));
    const next = screen.getByRole('dialog', { name: 'Marta' });
    expect(within(next).getByText('Este empleado todavía no tiene un perfil de trabajador con fotos.')).toBeInTheDocument();
  });
});
