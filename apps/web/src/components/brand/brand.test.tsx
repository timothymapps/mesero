// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Hero } from 'components/home/Hero';
import { HibiscusTile as HomeHibiscusTile, TileField as HomeTileField } from 'components/home/Ornaments';
import { ArchFrame } from './ArchFrame';
import { HibiscusTile } from './HibiscusTile';
import { TileField } from './TileField';

afterEach(() => cleanup());

describe('ArchFrame', () => {
  it.each([
    ['sm', ['rounded-tl-[2.5rem]']],
    ['md', ['rounded-tl-[4rem]']],
    ['lg', ['rounded-tl-[6rem]', 'lg:rounded-tl-[10rem]']],
  ] as const)('size %s gives the arch classes and the shared panel shape', (size, arch) => {
    const { container } = render(<ArchFrame size={size}>photo</ArchFrame>);
    const frame = container.firstElementChild as HTMLElement;
    for (const cls of ['relative', 'overflow-clip', 'rounded-panel', 'bg-muted', 'shadow-soft', ...arch]) {
      expect(frame).toHaveClass(cls);
    }
    expect(frame.className).not.toMatch(/overflow-hidden/);
    // Only the top-left arch is set: no other corner gets a custom radius.
    expect(frame.className).not.toMatch(/rounded-(tr|br|bl|b|t|l|r|s|e)-/);
  });

  it('defaults to the hero (lg) arch', () => {
    const { container } = render(<ArchFrame>x</ArchFrame>);
    expect(container.firstElementChild).toHaveClass('rounded-tl-[6rem]', 'lg:rounded-tl-[10rem]');
  });

  it('keeps the caller className and renders children', () => {
    render(
      <ArchFrame size="md" className="aspect-[4/3]">
        <span>foto</span>
      </ArchFrame>,
    );
    const text = screen.getByText('foto');
    expect(text.parentElement).toHaveClass('aspect-[4/3]', 'rounded-tl-[4rem]');
  });
});

describe('HibiscusTile', () => {
  it('is aria-hidden, not focusable and carries no role or title', () => {
    const { container } = render(<HibiscusTile className="h-16 w-16" />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
    expect(svg).not.toHaveAttribute('role');
    expect(svg.querySelector('title')).toBeNull();
    expect(svg).toHaveClass('h-16', 'w-16');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('default tone uses the cobalt outline', () => {
    const { container } = render(<HibiscusTile />);
    const body = container.querySelector('rect')!;
    expect(body).toHaveClass('stroke-primary');
    expect(body).not.toHaveClass('stroke-canvas');
  });

  it('inverse tone swaps the outline for the canvas colour on dark surfaces', () => {
    const { container } = render(<HibiscusTile tone="inverse" />);
    const body = container.querySelector('rect')!;
    expect(body).toHaveClass('fill-card', 'stroke-canvas');
    expect(body).not.toHaveClass('stroke-primary');
  });

  it('is re-exported from home/Ornaments unchanged', () => {
    expect(HomeHibiscusTile).toBe(HibiscusTile);
    expect(HomeTileField).toBe(TileField);
  });
});

describe('TileField', () => {
  it('is aria-hidden and not focusable', () => {
    const { container } = render(<TileField />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
  });
});

describe('hero frame', () => {
  it('renders the shared lg arch with the hero classes and keeps the drift layer', () => {
    const { container } = render(<Hero />);
    const backdrop = container.querySelector('[data-parallax="backdrop"]')!;
    const frame = backdrop.parentElement!;
    // Same class set as the hero before T1807 (the frame element, before the refactor).
    expect(frame.className.split(' ').sort()).toEqual(
      [
        'relative',
        'aspect-[4/3]',
        'overflow-clip',
        'rounded-panel',
        'rounded-tl-[6rem]',
        'bg-muted',
        'shadow-soft',
        'lg:rounded-tl-[10rem]',
      ].sort(),
    );
    expect(backdrop).toHaveClass('home-drift-backdrop');
    expect(container.querySelector('[data-parallax="foreground"]')).toHaveClass('home-drift-foreground');
  });
});
