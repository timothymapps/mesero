// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Card, interactiveCardClasses } from './card';

describe('Card hover lift (T1812)', () => {
  afterEach(() => cleanup());

  it('a plain card has no lift', () => {
    render(<Card>Resumen</Card>);
    const card = screen.getByText('Resumen');
    expect(card).not.toHaveClass('transition-motion-control');
    expect(card).not.toHaveClass('motion-safe:hover:-translate-y-px');
  });

  it('an interactive card lifts 1 px (motion-safe only) with a shadow change and the control transition', () => {
    render(<Card interactive>Turno</Card>);
    const card = screen.getByText('Turno');
    expect(card).toHaveClass('transition-motion-control', 'hover:shadow-overlay', 'motion-safe:hover:-translate-y-px');
    expect(card).toHaveClass('rounded-panel', 'shadow-soft');
    expect(card).not.toHaveAttribute('interactive');
  });

  it('exports the same lift classes for bespoke cards', () => {
    expect(interactiveCardClasses).toContain('motion-safe:hover:-translate-y-px');
  });
});
