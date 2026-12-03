// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResponsiveScheduler } from './ResponsiveScheduler';
import type { SchedulerProps } from './types';

// Fake viewport: matchMedia evaluates "(max-width: Npx)" against `width` and can fire change events.
let width = 1024;
let listeners: { mql: { matches: boolean }; fn: (e: { matches: boolean }) => void }[] = [];

function maxWidthMatches(query: string): boolean {
  const m = /max-width:\s*(\d+)px/.exec(query);
  return m ? width <= Number(m[1]) : false;
}

function setWidth(next: number) {
  width = next;
  for (const { mql, fn } of listeners) {
    mql.matches = maxWidthMatches((mql as unknown as { media: string }).media);
    fn({ matches: mql.matches });
  }
}

beforeEach(() => {
  width = 1024;
  listeners = [];
  window.matchMedia = vi.fn((query: string) => {
    const mql = {
      media: query,
      matches: maxWidthMatches(query),
      addEventListener: (_t: string, fn: (e: { matches: boolean }) => void) => listeners.push({ mql, fn }),
      removeEventListener: (_t: string, fn: (e: { matches: boolean }) => void) => {
        listeners = listeners.filter((l) => l.fn !== fn);
      },
    };
    return mql;
  }) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'matchMedia');
});

const props: SchedulerProps = {
  timezone: 'America/Puerto_Rico',
  view: 'week',
  date: '2027-03-04',
  resources: [{ id: 'p0', label: 'Ana' }],
  shifts: [
    { id: 's1', resourceId: 'p0', start: '2027-03-05T18:00:00Z', end: '2027-03-05T22:00:00Z', label: 'Mesero', tone: 'default', version: 1 },
  ],
  onCreate: async () => undefined,
  onMove: async () => undefined,
  onResize: async () => undefined,
  onSelect: () => undefined,
};

describe('ResponsiveScheduler', () => {
  it('renders the grid at 1024 px', () => {
    render(<ResponsiveScheduler {...props} />);
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(document.querySelector('.msu-agenda')).toBeNull();
  });

  it('renders the agenda at 375 px', () => {
    width = 375;
    render(<ResponsiveScheduler {...props} />);
    expect(screen.queryByRole('grid')).toBeNull();
    expect(document.querySelector('.msu-agenda')).not.toBeNull();
    expect(screen.getByRole('button', { name: /Mesero/ })).toBeInTheDocument();
  });

  it('switches from grid to agenda and back when the media query change event fires', () => {
    render(<ResponsiveScheduler {...props} />);
    expect(screen.getByRole('grid')).toBeInTheDocument();

    act(() => setWidth(375));
    expect(screen.queryByRole('grid')).toBeNull();
    expect(document.querySelector('.msu-agenda')).not.toBeNull();

    act(() => setWidth(1024));
    expect(screen.getByRole('grid')).toBeInTheDocument();
  });
});
