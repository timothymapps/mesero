// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Wordmark from './Wordmark';

afterEach(() => cleanup());

describe('Wordmark mark (T1809)', () => {
  it('is off by default: no tile in the home link', () => {
    const { container } = render(<Wordmark />);
    const home = screen.getByRole('link', { name: 'MeseroPR' });
    expect(home.querySelector('svg')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('with mark on: renders the tile inside the same home link, aria-hidden and not focusable', () => {
    const { container } = render(<Wordmark mark />);
    const home = screen.getByRole('link', { name: 'MeseroPR' });
    const tile = home.querySelector('svg');
    expect(tile).not.toBeNull();
    expect(tile).toHaveAttribute('aria-hidden', 'true');
    expect(tile).toHaveAttribute('focusable', 'false');
    expect(tile).toHaveClass('h-7', 'w-7');
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });

  it('keeps the accessible name and text content as the brand name with the mark on', () => {
    render(<Wordmark mark />);
    const home = screen.getByRole('link', { name: 'MeseroPR' });
    expect(home).toHaveAttribute('href', '/');
    expect(home.textContent).toBe('MeseroPR');
    expect(within(home).getByText('PR')).toHaveClass('text-flag');
  });

  it('inverse tone with mark: the tile uses the cream outline for the dark sidebar', () => {
    render(<Wordmark mark tone="inverse" />);
    const tile = screen.getByRole('link', { name: 'MeseroPR' }).querySelector('svg');
    expect(tile?.querySelector('rect')).toHaveClass('stroke-canvas');
  });

  it('default tone with mark: the tile keeps the cobalt outline', () => {
    render(<Wordmark mark />);
    const tile = screen.getByRole('link', { name: 'MeseroPR' }).querySelector('svg');
    expect(tile?.querySelector('rect')).toHaveClass('stroke-primary');
  });
});
