// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TipBadge } from './TipBadge';

describe('TipBadge', () => {
  afterEach(() => cleanup());

  it.each([
    ['POOLED', 'Propinas: pozo común'],
    ['INDIVIDUAL', 'Propinas: individuales'],
    ['NONE', 'Sin propinas'],
  ] as const)('renders %s as "%s"', (policy, text) => {
    render(<TipBadge policy={policy} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
