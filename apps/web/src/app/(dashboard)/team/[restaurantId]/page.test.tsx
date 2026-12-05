// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkerSummaryDto } from '@mesero/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TeamPage from './page';

const mp = vi.hoisted(() => ({ workerSummaries: vi.fn(), listOffers: vi.fn() }));
const db = vi.hoisted(() => ({
  restaurant: { findUnique: vi.fn() },
  membership: { findMany: vi.fn() },
}));

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u-owner', name: 'Owner' })) }));
vi.mock('lib/db', () => ({ db: () => db }));
vi.mock('../../../../server/authz', () => ({
  AuthzError: class AuthzError extends Error {},
  requireOwner: vi.fn(async () => ({})),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock('../../../../server/clients', async () => {
  const http = await import('../../../../server/clients/http');
  return {
    marketplace: () => mp,
    restaurantContext: (m: unknown) => m,
    ServiceError: http.ServiceError,
    ServiceUnavailableError: http.ServiceUnavailableError,
  };
});
vi.mock('../../../../actions/hiring', () => ({ setMembershipStatus: vi.fn(), acceptInviteAction: vi.fn() }));
vi.mock('../../../../actions/contact', () => ({ revealPhoneAction: vi.fn() }));

const R = 'r1';

/** A staff member with no offer, application or match with this restaurant: the case T1705 fixes. */
const MARTA = {
  id: 'm-marta',
  role: 'STAFF',
  status: 'ACTIVE',
  engagement: 'GIG',
  user: { id: 'u-marta', name: 'Marta R.', phoneNumberVerified: true },
};

const martaProfile: WorkerSummaryDto = {
  userId: 'u-marta',
  firstName: 'Marta',
  lastInitial: 'R',
  bio: 'Sé de vinos y de mesa para cenas grandes.',
  photoUrl: null,
  galleryUrls: [],
  positions: ['SERVER'],
  cuisineTypes: [],
  ratingAvg: 4.5,
  ratingCount: 2,
};

async function renderPage() {
  const ui = await TeamPage({ params: Promise.resolve({ restaurantId: R }) });
  return render(ui);
}

describe('team page: employee profiles without offers (T1705)', () => {
  beforeEach(() => {
    mp.workerSummaries.mockReset();
    mp.listOffers.mockReset();
    db.restaurant.findUnique.mockReset().mockResolvedValue({ id: R, name: 'La Placita' });
    db.membership.findMany.mockReset().mockResolvedValue([MARTA]);
  });
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
  });

  it('asks Marketplace for the member profiles (never listOffers) and shows the profile on "Ver detalles" with the bio', async () => {
    const user = userEvent.setup();
    mp.workerSummaries.mockResolvedValue([martaProfile]);
    await renderPage();

    expect(mp.listOffers).not.toHaveBeenCalled();
    expect(mp.workerSummaries).toHaveBeenCalledWith(expect.anything(), { restaurantId: R, userIds: ['u-marta'] });

    await user.click(screen.getByRole('button', { name: 'Ver detalles de Marta R.' }));
    const dialog = screen.getByRole('dialog', { name: 'Marta R.' });
    expect(within(dialog).getByText('Sé de vinos y de mesa para cenas grandes.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/todavía no tiene un perfil/)).toBeNull();
    // No phone, ever, on the sheet: the reveal stays behind the row button.
    expect(within(dialog).queryByRole('button', { name: 'Ver teléfono' })).toBeNull();
  });

  it('sends only ACTIVE members to Marketplace; an invited or ended member is still listed, without a profile call', async () => {
    db.membership.findMany.mockResolvedValue([
      MARTA,
      { ...MARTA, id: 'm-invited', status: 'INVITED', user: { id: 'u-invited', name: 'Invitado I.', phoneNumberVerified: false } },
      { ...MARTA, id: 'm-ended', status: 'ENDED', user: { id: 'u-ended', name: 'Ex E.', phoneNumberVerified: false } },
    ]);
    mp.workerSummaries.mockResolvedValue([martaProfile]);
    await renderPage();
    expect(mp.workerSummaries).toHaveBeenCalledWith(expect.anything(), { restaurantId: R, userIds: ['u-marta'] });
    expect(screen.getByText('Invitado I.')).toBeInTheDocument();
    expect(screen.getByText('Ex E.')).toBeInTheDocument();
  });

  it('when Marketplace is down the page still renders and the sheet shows the row facts', async () => {
    const user = userEvent.setup();
    const { ServiceError } = await import('../../../../server/clients/http');
    mp.workerSummaries.mockRejectedValue(new ServiceError('marketplace', 503, 'UNAVAILABLE'));
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Ver detalles de Marta R.' }));
    const dialog = screen.getByRole('dialog', { name: 'Marta R.' });
    expect(within(dialog).getByText('Este empleado todavía no tiene un perfil de trabajador con fotos.')).toBeInTheDocument();
  });

  it('a member with no worker profile gets the row facts, and no Marketplace call when the team is empty', async () => {
    mp.workerSummaries.mockResolvedValue([]);
    await renderPage();
    expect(mp.workerSummaries).toHaveBeenCalledTimes(1);

    cleanup();
    db.membership.findMany.mockResolvedValue([]);
    mp.workerSummaries.mockClear();
    await renderPage();
    expect(mp.workerSummaries).not.toHaveBeenCalled();
  });
});
