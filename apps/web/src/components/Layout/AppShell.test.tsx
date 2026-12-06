// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/me',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('lib/auth/client', () => ({ authClient: { signOut: vi.fn() } }));

import AppShell from './AppShell';
import type { NavGroup } from './nav-groups';

const groups: NavGroup[] = [
  {
    key: 'general',
    kind: 'general',
    label: null,
    items: [{ href: '/me', label: 'Mi cuenta', icon: 'Calendar' }],
  },
];

afterEach(() => cleanup());

describe('AppShell brand mark (T1809)', () => {
  it('renders the wordmark with the tile in the desktop sidebar and the mobile top bar', () => {
    render(
      <AppShell groups={groups}>
        <p>contenido</p>
      </AppShell>,
    );
    // The sidebar and the mobile bar each hold one home link with the same accessible name.
    const homes = screen.getAllByRole('link', { name: 'MeseroPR' });
    expect(homes).toHaveLength(2);
    for (const home of homes) {
      expect(home).toHaveAttribute('href', '/');
      const tile = home.querySelector('svg');
      expect(tile).not.toBeNull();
      expect(tile).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('uses the inverse tile in the sidebar and the default tile in the mobile bar', () => {
    const { container } = render(
      <AppShell groups={groups}>
        <p>contenido</p>
      </AppShell>,
    );
    const sidebar = container.querySelector('aside') as HTMLElement;
    const header = container.querySelector('header') as HTMLElement;
    expect(within(sidebar).getByRole('link', { name: 'MeseroPR' }).querySelector('rect')).toHaveClass('stroke-canvas');
    expect(within(header).getByRole('link', { name: 'MeseroPR' }).querySelector('rect')).toHaveClass('stroke-primary');
  });

  it('keeps the page content in place', () => {
    render(
      <AppShell groups={groups}>
        <p>contenido</p>
      </AppShell>,
    );
    expect(screen.getByText('contenido')).toBeInTheDocument();
  });
});

describe('AppShell page transitions (T1811)', () => {
  it('marks the sidebar and the top bar to stay still, and renders the page inside <main> without View Transitions', () => {
    const { container } = render(
      <AppShell groups={groups}>
        <p>contenido</p>
      </AppShell>,
    );
    expect(container.querySelector('aside')).toHaveClass('vt-app-sidebar');
    expect(container.querySelector('header')).toHaveClass('vt-app-topbar');
    expect(container.querySelector('main')).toContainElement(screen.getByText('contenido'));
    expect(document.documentElement).not.toHaveAttribute('data-detail-vt');
  });
});
