// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { pillStatusForShift, StatusPill, type PillStatus } from './StatusPill';

describe('StatusPill', () => {
  afterEach(() => cleanup());

  it.each<[PillStatus, string, string]>([
    ['open', 'Abierto', 'bg-status-open'],
    ['confirmed', 'Confirmado', 'bg-status-confirmed'],
    ['pending', 'Pendiente', 'bg-status-pending'],
    ['cancelled', 'Cancelado', 'bg-status-cancelled'],
  ])('%s shows the text label "%s" with its colour pair', (status, text, bg) => {
    render(<StatusPill status={status} />);
    const pill = screen.getByText(text);
    expect(pill).toHaveAttribute('data-status', status);
    expect(pill).toHaveClass(bg, `text-status-${status}-foreground`);
  });

  it('keeps a visible label when a custom one is given, and falls back when it is blank', () => {
    const { rerender } = render(<StatusPill status="open" label="Sin asignar" />);
    expect(screen.getByText('Sin asignar')).toBeVisible();
    rerender(<StatusPill status="open" label="   " />);
    expect(screen.getByText('Abierto')).toBeVisible();
  });

  it('maps only existing shift states', () => {
    expect(pillStatusForShift('DRAFT', true)).toBe('pending');
    expect(pillStatusForShift('PUBLISHED', false)).toBe('open');
    expect(pillStatusForShift('PUBLISHED', true)).toBe('confirmed');
    expect(pillStatusForShift('ASSIGNED', true)).toBe('confirmed');
    expect(pillStatusForShift('CANCELLED', true)).toBe('cancelled');
    expect(pillStatusForShift('COMPLETED', true)).toBeNull();
  });
});
