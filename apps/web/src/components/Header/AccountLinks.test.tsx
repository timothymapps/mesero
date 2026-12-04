// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ data: null as null | { user: { id: string } } }));
const signOut = vi.hoisted(() => vi.fn(async () => undefined));
const push = vi.hoisted(() => vi.fn());
vi.mock('lib/auth/client', () => ({ authClient: { useSession: () => session, signOut } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

import AccountLinks from './AccountLinks';

describe('AccountLinks (public header)', () => {
  afterEach(() => {
    cleanup();
    session.data = null;
  });

  it('signed out: shows only "Iniciar sesión" linking to /login', () => {
    render(<AccountLinks variant="desktop" />);
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
  });

  it('signed in: shows "Mi cuenta" and "Cerrar sesión", not "Iniciar sesión"', () => {
    session.data = { user: { id: 'u1' } };
    render(<AccountLinks variant="mobile" />);
    expect(screen.getByRole('link', { name: 'Mi cuenta' })).toHaveAttribute('href', '/me');
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
  });

  it('"Cerrar sesión" signs out and goes home', async () => {
    session.data = { user: { id: 'u1' } };
    render(<AccountLinks variant="desktop" />);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/'));
    expect(signOut).toHaveBeenCalledOnce();
  });
});
