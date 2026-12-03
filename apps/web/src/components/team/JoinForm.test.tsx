// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptInviteAction } from '../../actions/hiring';
import { JoinForm } from './JoinForm';
import { extractInviteToken } from './inviteToken';

vi.mock('../../actions/hiring', () => ({ acceptInviteAction: vi.fn(), setMembershipStatus: vi.fn() }));

const acceptMock = vi.mocked(acceptInviteAction);
const NOTICE = 'Tu número de teléfono será visible para el dueño del restaurante si te contratan.';
const TOKEN = 'abcDEF123_-x';

describe('extractInviteToken', () => {
  it('extracts the token from a pasted link', () => {
    expect(extractInviteToken(`https://mesero.pr/join/${TOKEN}`)).toBe(TOKEN);
    expect(extractInviteToken(`  https://mesero.pr/join/${TOKEN}?src=wa  `)).toBe(TOKEN);
  });

  it('accepts a raw token and rejects empty or malformed input', () => {
    expect(extractInviteToken(TOKEN)).toBe(TOKEN);
    expect(extractInviteToken('')).toBeNull();
    expect(extractInviteToken('no es una clave')).toBeNull();
  });
});

describe('JoinForm', () => {
  beforeEach(() => {
    acceptMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the phone visibility notice before the button', () => {
    render(<JoinForm />);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unirme' })).toBeInTheDocument();
  });

  it('extracts the token from a pasted full link', async () => {
    acceptMock.mockResolvedValueOnce({ ok: true, membershipId: 'm1', status: 'PENDING' });
    const user = userEvent.setup();
    render(<JoinForm />);

    await user.type(screen.getByLabelText('Clave de invitación'), `https://mesero.pr/join/${TOKEN}`);
    await user.click(screen.getByRole('button', { name: 'Unirme' }));

    expect(acceptMock).toHaveBeenCalledWith(TOKEN);
    expect(await screen.findByText('Solicitud enviada. El dueño del restaurante revisará tu solicitud.')).toBeInTheDocument();
  });

  it('submits a raw token as typed', async () => {
    acceptMock.mockResolvedValueOnce({ ok: false, code: 'INVITE_EXPIRED' });
    const user = userEvent.setup();
    render(<JoinForm />);

    await user.type(screen.getByLabelText('Clave de invitación'), TOKEN);
    await user.click(screen.getByRole('button', { name: 'Unirme' }));

    expect(acceptMock).toHaveBeenCalledWith(TOKEN);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La clave de invitación venció. Pide una nueva al dueño del restaurante.',
    );
  });

  it('uses the token from the URL on /join/[token] without asking for a key', async () => {
    acceptMock.mockResolvedValueOnce({ ok: true, membershipId: 'm1', status: 'PENDING' });
    const user = userEvent.setup();
    render(<JoinForm token={TOKEN} />);

    expect(screen.queryByLabelText('Clave de invitación')).not.toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unirme' }));

    expect(acceptMock).toHaveBeenCalledWith(TOKEN);
  });
});
