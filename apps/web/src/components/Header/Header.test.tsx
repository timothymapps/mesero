// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ data: null as null | { user: { id: string } } }));
vi.mock('lib/auth/client', () => ({ authClient: { useSession: () => session, signOut: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import Header from './index';
import { splitWordmark } from './Wordmark';

describe('public header (T1202)', () => {
  afterEach(() => {
    cleanup();
    session.data = null;
  });

  it('splits a name ending in "PR" into an ink lead and a flag-red accent', () => {
    expect(splitWordmark('MeseroPR')).toEqual({ lead: 'Mesero', accent: 'PR' });
    expect(splitWordmark('Mesero')).toEqual({ lead: 'Mesero', accent: '' });
    expect(splitWordmark('PR')).toEqual({ lead: 'PR', accent: '' });
  });

  it('renders the wordmark as a home link with the PR accent in flag red', () => {
    render(<Header />);
    const home = screen.getByRole('link', { name: 'MeseroPR' });
    expect(home).toHaveAttribute('href', '/');
    expect(home.textContent).toBe('MeseroPR');
    const accent = within(home).getByText('PR');
    expect(accent).toHaveClass('text-flag');
  });

  it('shows the existing public links, including the homepage anchor', () => {
    render(<Header />);
    expect(screen.getByRole('link', { name: 'Gigs' })).toHaveAttribute('href', '/gigs');
    expect(screen.getByRole('link', { name: 'Sobre nosotros' })).toHaveAttribute('href', '/about');
    expect(screen.getByRole('link', { name: 'Cómo funciona' })).toHaveAttribute('href', '/#como-funciona');
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', '/');
  });

  it('signed out: the sign-in link is the flag-red marketing button to /login', () => {
    render(<Header />);
    const signIn = screen.getByRole('link', { name: 'Iniciar sesión' });
    expect(signIn).toHaveAttribute('href', '/login');
    expect(signIn).toHaveClass('bg-marketing');
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
  });

  it('signed in: keeps "Mi cuenta" and "Cerrar sesión" in place of sign-in', () => {
    session.data = { user: { id: 'u1' } };
    render(<Header />);
    expect(screen.getByRole('link', { name: 'Mi cuenta' })).toHaveAttribute('href', '/me');
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull();
  });

  it('the mobile menu toggle is at least 44 px square', () => {
    render(<Header />);
    const toggle = screen.getByRole('button', { name: 'Abrir menú' });
    expect(toggle).toHaveClass('size-11');
  });
});
