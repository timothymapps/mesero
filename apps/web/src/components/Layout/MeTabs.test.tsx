// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentMeTab, MeTabs } from './MeTabs';

const state = vi.hoisted(() => ({ pathname: '/me/shifts' }));
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname }));

const tabs = [
  { href: '/me/shifts', label: 'Turnos' },
  { href: '/me/profile', label: 'Mi perfil' },
  { href: '/me/profile/photos', label: 'Fotos' },
];

describe('MeTabs (T1812)', () => {
  afterEach(() => cleanup());

  it('picks the longest matching tab for the path', () => {
    expect(currentMeTab(tabs, '/me/shifts')).toBe('/me/shifts');
    expect(currentMeTab(tabs, '/me/shifts/12')).toBe('/me/shifts');
    expect(currentMeTab(tabs, '/me/profile/photos')).toBe('/me/profile/photos');
    expect(currentMeTab(tabs, '/me/profile')).toBe('/me/profile');
    expect(currentMeTab(tabs, '/me/shiftsX')).toBeNull();
    expect(currentMeTab(tabs, null)).toBeNull();
  });

  it('gives the current tab aria-current and the animated indicator; the others get neither', () => {
    state.pathname = '/me/shifts';
    render(<MeTabs tabs={tabs} />);
    const current = screen.getByRole('link', { name: 'Turnos' });
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current.querySelector('[data-nav-indicator]')).toHaveClass('animate-scale-in');

    const other = screen.getByRole('link', { name: 'Mi perfil' });
    expect(other).not.toHaveAttribute('aria-current');
    expect(other.querySelector('[data-nav-indicator]')).toBeNull();
  });
});
