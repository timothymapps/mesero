// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import type { WorkerProfileDto } from '@mesero/contracts';
import { ProfileForm } from './ProfileForm';

const mocks = vi.hoisted(() => ({ saveMyProfile: vi.fn() }));

vi.mock('./actions', () => ({ saveMyProfile: mocks.saveMyProfile }));

const P = esPR.me.profile;

const SAVED: WorkerProfileDto = {
  userId: '00000000-0000-4000-8000-0000000000e1',
  firstName: 'Ana',
  lastInitial: 'R',
  bio: null,
  photoUrl: null,
  positions: ['SERVER'],
  cuisineTypes: [],
  townCodes: ['SAN_JUAN'],
  preferredDays: [1],
  preferredBands: ['DINNER'],
  maxHoursPerWeek: 30,
  minHourlyCents: 1250,
  minShiftMinutes: 240,
  maxShiftMinutes: 480,
  discoverable: true,
  phoneVerified: true,
  ratingAvg: null,
  ratingCount: 0,
};

function renderNew(over: Partial<Parameters<typeof ProfileForm>[0]> = {}) {
  return render(
    <ProfileForm initial={null} suggestedFirstName="Ana" suggestedLastInitial="R" phoneVerified={false} {...over} />,
  );
}

describe('ProfileForm', () => {
  beforeEach(() => {
    mocks.saveMyProfile.mockReset();
    mocks.saveMyProfile.mockResolvedValue({ ok: true, data: SAVED });
  });

  afterEach(() => {
    cleanup();
  });

  it('prefills the name from the suggestions when there is no profile yet', () => {
    renderNew();
    expect(screen.getByLabelText(P.firstName)).toHaveValue('Ana');
    expect(screen.getByLabelText(/^Inicial del apellido/)).toHaveValue('R');
  });

  it('does not send photoUrl, so the stored photo is kept (T1102)', async () => {
    const user = userEvent.setup();
    renderNew({ initial: SAVED, phoneVerified: true });

    await user.click(screen.getByRole('button', { name: P.save }));

    const payload = mocks.saveMyProfile.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('photoUrl');
  });

  it('keeps discoverable unchecked by default and sends it as false', async () => {
    const user = userEvent.setup();
    renderNew();
    expect(screen.getByRole('checkbox', { name: P.discoverable })).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: P.save }));

    expect(mocks.saveMyProfile).toHaveBeenCalledWith(expect.objectContaining({ discoverable: false }));
  });

  it('converts dollars to cents and hours to minutes in the submitted payload', async () => {
    const user = userEvent.setup();
    renderNew();

    await user.type(screen.getByLabelText(/^Tarifa mínima por hora/), '12.50');
    await user.type(screen.getByLabelText(/^Duración mínima del turno/), '4');
    await user.type(screen.getByLabelText(/^Duración máxima del turno/), '8.5');
    await user.type(screen.getByLabelText(/^Máximo de horas por semana/), '30');
    await user.click(screen.getByRole('button', { name: P.save }));

    expect(mocks.saveMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        minHourlyCents: 1250,
        minShiftMinutes: 240,
        maxShiftMinutes: 510,
        maxHoursPerWeek: 30,
      }),
    );
  });

  it('sends empty optional numbers as null', async () => {
    const user = userEvent.setup();
    renderNew();

    await user.click(screen.getByRole('button', { name: P.save }));

    expect(mocks.saveMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        maxHoursPerWeek: null,
        minHourlyCents: null,
        minShiftMinutes: null,
        maxShiftMinutes: null,
      }),
    );
  });

  it('shows saved values converted back to dollars and hours', () => {
    renderNew({ initial: SAVED });
    expect(screen.getByLabelText(/^Tarifa mínima por hora/)).toHaveValue('12.50');
    expect(screen.getByLabelText(/^Duración mínima del turno/)).toHaveValue(4);
    expect(screen.getByLabelText(/^Duración máxima del turno/)).toHaveValue(8);
    expect(screen.getByRole('checkbox', { name: P.discoverable })).toBeChecked();
  });

  it('sends the chosen positions, towns, days and bands as codes', async () => {
    const user = userEvent.setup();
    renderNew();

    await user.click(screen.getByRole('checkbox', { name: 'Mesero/a' }));
    // The town is picked on the map; the list checkbox (in "Ver lista") follows it.
    const map = screen.getByRole('group', { name: P.townsMapLabel });
    await user.click(within(map).getByRole('checkbox', { name: 'Carolina' }));
    expect(screen.getAllByRole('checkbox', { name: 'Carolina' }).every((c) => c.getAttribute('aria-checked') === 'true' || (c as HTMLInputElement).checked)).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: 'Mié' }));
    await user.click(screen.getByRole('checkbox', { name: 'Cena' }));
    await user.click(screen.getByRole('button', { name: P.save }));

    expect(mocks.saveMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        positions: ['SERVER'],
        cuisineTypes: [],
        townCodes: ['CAROLINA'],
        preferredDays: [2],
        preferredBands: ['DINNER'],
      }),
    );
  });

  it('"Tipos de cocina que conoces" (T1700): sends the chosen codes and allows at most 5', async () => {
    const user = userEvent.setup();
    renderNew();
    const group = screen.getByRole('group', { name: P.cuisineTitle });
    const labels = ['Comida criolla', 'Mariscos', 'Bar y coctelería', 'Fusión', 'Italiana'];
    for (const name of labels) await user.click(within(group).getByRole('checkbox', { name }));
    // The 6th box is disabled once 5 are picked; unchecking one frees it again.
    expect(within(group).getByRole('checkbox', { name: 'Mexicana' })).toBeDisabled();
    await user.click(within(group).getByRole('checkbox', { name: 'Italiana' }));
    expect(within(group).getByRole('checkbox', { name: 'Mexicana' })).toBeEnabled();
    await user.click(within(group).getByRole('checkbox', { name: 'Italiana' }));
    await user.click(screen.getByRole('button', { name: P.save }));
    expect(mocks.saveMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ cuisineTypes: ['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION', 'ITALIANA'] }),
    );
  });

  it('shows the saved cuisines checked', () => {
    renderNew({ initial: { ...SAVED, cuisineTypes: ['TIPICA'] } });
    const group = screen.getByRole('group', { name: P.cuisineTitle });
    expect(within(group).getByRole('checkbox', { name: 'Comida típica' })).toBeChecked();
    expect(within(group).getByRole('checkbox', { name: 'Comida criolla' })).not.toBeChecked();
  });

  it('shows the Spanish success status after a save', async () => {
    const user = userEvent.setup();
    renderNew();
    await user.click(screen.getByRole('button', { name: P.save }));
    expect(await screen.findByRole('status')).toHaveTextContent(P.saved);
  });

  it('"Sobre mí" says no phone numbers under the field, and a phone there gets the Spanish refusal (T1705 review)', async () => {
    const user = userEvent.setup();
    mocks.saveMyProfile.mockResolvedValue({ ok: false, code: 'BIO_PHONE' });
    renderNew();
    expect(screen.getByText(P.bioHelp)).toHaveTextContent('No incluyas números de teléfono');
    await user.click(screen.getByRole('button', { name: P.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No incluyas números de teléfono en «Sobre mí». Los restaurantes te contactan por la app.');
  });

  it('maps a failed save code to its Spanish message, never raw text', async () => {
    const user = userEvent.setup();
    mocks.saveMyProfile.mockResolvedValue({ ok: false, code: 'UNAVAILABLE' });
    renderNew();
    await user.click(screen.getByRole('button', { name: P.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(P.errors.UNAVAILABLE);

    mocks.saveMyProfile.mockResolvedValue({ ok: false, code: 'SOMETHING_ELSE' });
    await user.click(screen.getByRole('button', { name: P.save }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(P.errors.generic));
    expect(screen.queryByText('SOMETHING_ELSE')).toBeNull();
  });

  it('does not call the server for an unreadable rate and shows the validation message', async () => {
    const user = userEvent.setup();
    renderNew();
    await user.type(screen.getByLabelText(/^Tarifa mínima por hora/), '12,5');
    await user.click(screen.getByRole('button', { name: P.save }));
    expect(mocks.saveMyProfile).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(P.errors.VALIDATION);
  });

  it('shows the read-only phone verification badge', () => {
    const { unmount } = renderNew({ phoneVerified: true });
    expect(screen.getByText(P.phoneVerified)).toBeInTheDocument();
    unmount();
    renderNew({ phoneVerified: false });
    expect(screen.getByText(P.phoneUnverified)).toBeInTheDocument();
  });

  it('has no input named or labelled as phone, email or correo', () => {
    const { container } = renderNew();
    const inputs = Array.from(container.querySelectorAll('input, textarea, select'));
    expect(inputs.length).toBeGreaterThan(5);
    for (const el of inputs) {
      const labels = (el as HTMLInputElement).labels ? Array.from((el as HTMLInputElement).labels ?? []).map((l) => l.textContent ?? '') : [];
      const haystack = [el.getAttribute('name') ?? '', el.getAttribute('id') ?? '', el.getAttribute('aria-label') ?? '', ...labels].join(' ');
      expect(haystack).not.toMatch(/phone|email|tel[eé]fono|correo/i);
    }
  });
});
