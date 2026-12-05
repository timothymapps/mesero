// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { MenuButton } from './MenuButton';

const MENU = 'https://app.mesero.test/api/images/menus/3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';

describe('MenuButton: "Ver menú" with zoom (T1702)', () => {
  afterEach(() => cleanup());

  it('opens the menu photo full size; click toggles zoom; Acercar / Alejar are the button equivalents; Esc closes', async () => {
    const user = userEvent.setup();
    render(<MenuButton menuUrl={MENU} restaurantName="La Fonda" />);
    const trigger = screen.getByRole('button', { name: 'Ver menú' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Menú de La Fonda' });
    const img = within(dialog).getByRole('img', { name: 'Menú de La Fonda' });
    expect(img).toHaveAttribute('src', MENU);
    expect(img).toHaveAttribute('data-scale', '1');

    await user.click(img);
    expect(img).toHaveAttribute('data-scale', '2.5');
    await user.click(img);
    expect(img).toHaveAttribute('data-scale', '1');

    const zoomOut = within(dialog).getByRole('button', { name: 'Alejar' });
    expect(zoomOut).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Acercar' }));
    expect(img).toHaveAttribute('data-scale', '1.5');
    await user.click(zoomOut);
    expect(img).toHaveAttribute('data-scale', '1');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it('two-finger pinch zooms, up to 4×', async () => {
    const user = userEvent.setup();
    render(<MenuButton menuUrl={MENU} restaurantName="La Fonda" />);
    await user.click(screen.getByRole('button', { name: 'Ver menú' }));
    const frame = screen.getByTestId('menu-frame');
    const img = screen.getByRole('img', { name: 'Menú de La Fonda' });
    fireEvent.pointerDown(frame, { pointerId: 1, clientX: 100, clientY: 100, pointerType: 'touch' });
    fireEvent.pointerDown(frame, { pointerId: 2, clientX: 200, clientY: 100, pointerType: 'touch' });
    fireEvent.pointerMove(frame, { pointerId: 2, clientX: 300, clientY: 100, pointerType: 'touch' });
    expect(img).toHaveAttribute('data-scale', '2');
    fireEvent.pointerMove(frame, { pointerId: 2, clientX: 900, clientY: 100, pointerType: 'touch' });
    expect(img).toHaveAttribute('data-scale', '4');
    fireEvent.pointerUp(frame, { pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerUp(frame, { pointerId: 2, pointerType: 'touch' });
    // The click a browser may send after the pinch does not toggle the zoom back.
    fireEvent.click(img);
    expect(img).toHaveAttribute('data-scale', '4');
  });
});
