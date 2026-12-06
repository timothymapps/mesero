// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppShell from './AppShell';
import type { NavGroup } from './nav-groups';

const state = vi.hoisted(() => ({ pathname: '/gigs' }));
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname }));
vi.mock('components/Header/Wordmark', () => ({ default: () => null }));
vi.mock('components/auth/SignOutButton', () => ({ default: () => null }));

const groups: NavGroup[] = [
  {
    key: 'general',
    kind: 'general',
    label: null,
    items: [
      { href: '/gigs', label: 'Gigs', icon: 'Search' },
      { href: '/for-you', label: 'Para ti', icon: 'Sparkles' },
    ],
  },
];

describe('AppShell nav active indicator (T1812)', () => {
  afterEach(() => cleanup());

  it('marks the current link and gives it the animated indicator; other links get none', () => {
    state.pathname = '/gigs';
    render(<AppShell groups={groups}>contenido</AppShell>);
    // The mobile menu is a closed dialog until opened, so the sidebar is the only nav rendered.
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    const current = within(nav).getByRole('link', { name: 'Gigs' });
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current.querySelector('[data-nav-indicator]')).toHaveClass('animate-scale-in');

    const other = within(nav).getByRole('link', { name: 'Para ti' });
    expect(other).not.toHaveAttribute('aria-current');
    expect(other.querySelector('[data-nav-indicator]')).toBeNull();
  });

  it('moves the indicator with the path', () => {
    state.pathname = '/for-you';
    render(<AppShell groups={groups}>contenido</AppShell>);
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByRole('link', { name: 'Para ti' }).querySelector('[data-nav-indicator]')).not.toBeNull();
    expect(within(nav).getByRole('link', { name: 'Gigs' }).querySelector('[data-nav-indicator]')).toBeNull();
  });
});
