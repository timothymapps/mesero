// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HoursSummary } from './HoursSummary';
import { weekStartMonday } from './time';

describe('HoursSummary', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders the weekly total in hours and minutes', () => {
    render(<HoursSummary weekStart="2026-11-30" scheduledMinutes={510} />);

    expect(screen.getByText('8 h 30 min')).toBeInTheDocument();
    expect(screen.getByText('Total de la semana')).toBeInTheDocument();
  });

  it('renders zero hours for an empty week', () => {
    render(<HoursSummary weekStart="2026-11-30" scheduledMinutes={0} />);

    expect(screen.getByText('0 h 0 min')).toBeInTheDocument();
  });

  it('shows the week start date', () => {
    render(<HoursSummary weekStart="2026-11-30" scheduledMinutes={60} />);

    expect(screen.getByText(/Semana que empieza el 30 de noviembre de 2026/)).toBeInTheDocument();
  });
});

describe('weekStartMonday', () => {
  it('maps any day of the week to its Monday', () => {
    expect(weekStartMonday('2026-12-03')).toBe('2026-11-30'); // Thursday
    expect(weekStartMonday('2026-11-30')).toBe('2026-11-30'); // Monday
    expect(weekStartMonday('2026-12-06')).toBe('2026-11-30'); // Sunday
  });
});
