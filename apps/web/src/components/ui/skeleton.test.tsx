// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LoadingRegion, Skeleton } from './skeleton';

describe('Skeleton (T1812)', () => {
  afterEach(() => cleanup());

  it('pulses, is hidden from assistive technology and uses the muted token', () => {
    const { container } = render(<Skeleton className="h-4 w-20" />);
    const block = container.firstElementChild;
    expect(block).toHaveAttribute('aria-hidden', 'true');
    expect(block).toHaveClass('animate-pulse', 'bg-muted', 'rounded-control', 'h-4', 'w-20');
  });
});

describe('LoadingRegion (T1812)', () => {
  afterEach(() => cleanup());

  it('is a polite busy status with the es-PR "Cargando…" label', () => {
    render(
      <LoadingRegion>
        <Skeleton />
      </LoadingRegion>,
    );
    const region = screen.getByRole('status', { name: 'Cargando…' });
    expect(region).toHaveAttribute('aria-busy', 'true');
    expect(region).toHaveAttribute('aria-live', 'polite');
  });
});
