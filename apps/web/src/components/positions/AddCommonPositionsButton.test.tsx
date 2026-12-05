// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { esPR } from '@mesero/ui/i18n';

vi.mock('./actions', () => ({ addCommonPositionsAction: vi.fn() }));

import { AddCommonPositionsButton } from './AddCommonPositionsButton';

const T = esPR.owner.positions;

describe('AddCommonPositionsButton', () => {
  afterEach(() => cleanup());

  it('uses the primary style on a new restaurant (emphasized)', () => {
    render(<AddCommonPositionsButton restaurantId="r1" emphasized />);
    const button = screen.getByRole('button', { name: T.addCommon });
    expect(button).toHaveClass('bg-primary', 'text-primary-foreground');
    expect(button).toHaveAttribute('data-emphasized', 'true');
  });

  it('keeps the plain style by default', () => {
    render(<AddCommonPositionsButton restaurantId="r1" />);
    const button = screen.getByRole('button', { name: T.addCommon });
    expect(button).not.toHaveClass('bg-primary');
    expect(button).not.toHaveAttribute('data-emphasized');
  });
});
