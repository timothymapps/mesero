// @vitest-environment jsdom
// Keyboard control of a focused shift (T524): payloads per key at snap 15 and 30, rows, resize with min length,
// Enter, Delete with rollback, read-only and busy, roving tabindex, focus kept after a move, live region text.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scheduler } from '../Scheduler';
import type { SchedulerProps, SchedulerShift } from '../types';

const TZ = 'America/Puerto_Rico';

// Restaurant wall-clock time as UTC ISO (Puerto Rico is UTC-4 all year).
const loc = (date: string, hhmm: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh + 4, mm)).toISOString();
};

afterEach(cleanup);

const noop = async () => undefined;
const ana: SchedulerShift = {
  id: 's1',
  resourceId: 'p0',
  start: loc('2027-03-01', '10:00'),
  end: loc('2027-03-01', '14:00'),
  label: 'Mesero',
  tone: 'default',
  version: 3,
};

function setup(over: Partial<SchedulerProps> = {}) {
  const props: SchedulerProps = {
    timezone: TZ,
    view: 'week',
    date: '2027-03-04',
    resources: [
      { id: 'p0', label: 'Ana', group: 'Cocina' },
      { id: 'p1', label: 'Beto', group: 'Cocina' },
    ],
    shifts: [ana],
    onCreate: vi.fn(noop),
    onMove: vi.fn(noop),
    onResize: vi.fn(noop),
    onSelect: vi.fn(),
    ...over,
  };
  const utils = render(<Scheduler {...props} />);
  return { ...utils, props };
}

const shiftEl = (id: string) => document.querySelector(`[data-shift="${id}"]`) as HTMLElement;
// Our region, not dnd-kit's own role="status" region (which the Scheduler also renders).
const status = () => document.querySelector<HTMLElement>('.msu-sr-only[role="status"]') as HTMLElement;

/** Focuses a shift piece (inside act, so the roving-tabindex state is flushed) and presses one key. */
async function press(id: string, keys: string) {
  act(() => shiftEl(id).focus());
  await userEvent.keyboard(keys);
}

describe('arrow keys move one snap, keeping the row and duration', () => {
  it('ArrowRight and ArrowLeft at snap 15', async () => {
    const { props } = setup();
    await press('s1', '{ArrowRight}');
    expect(props.onMove).toHaveBeenCalledTimes(1);
    expect(props.onMove).toHaveBeenLastCalledWith({
      id: 's1',
      version: 3,
      resourceId: 'p0',
      start: loc('2027-03-01', '10:15'),
      end: loc('2027-03-01', '14:15'),
    });
    // Presses act on the shift as it is shown (the optimistic position), so the second step is relative to 10:15.
    await press('s1', '{ArrowLeft}');
    expect(props.onMove).toHaveBeenCalledTimes(2);
    expect(props.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ start: ana.start, end: ana.end }));
  });

  it('ArrowRight and ArrowLeft at snap 30', async () => {
    const { props } = setup({ snapMinutes: 30 });
    await press('s1', '{ArrowRight}');
    expect(props.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ resourceId: 'p0', start: loc('2027-03-01', '10:30'), end: loc('2027-03-01', '14:30') }));
    await press('s1', '{ArrowLeft}');
    expect(props.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ start: ana.start, end: ana.end }));
    expect(props.onMove).toHaveBeenCalledTimes(2);
  });

  it('ArrowLeft from the start of the day moves to the previous snap, duration kept', async () => {
    const early: SchedulerShift = { ...ana, start: loc('2027-03-01', '09:30'), end: loc('2027-03-01', '13:30') };
    const { props } = setup({ shifts: [early], snapMinutes: 30 });
    await press('s1', '{ArrowLeft}');
    expect(props.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ start: loc('2027-03-01', '09:00'), end: loc('2027-03-01', '13:00') }));
  });

  it('ArrowDown moves to the next row and ArrowUp to the previous one, same times', async () => {
    const { props } = setup();
    await press('s1', '{ArrowDown}');
    expect(props.onMove).toHaveBeenLastCalledWith({ id: 's1', version: 3, resourceId: 'p1', start: ana.start, end: ana.end });
    await press('s1', '{ArrowUp}');
    expect(props.onMove).toHaveBeenLastCalledWith({ id: 's1', version: 3, resourceId: 'p0', start: ana.start, end: ana.end });
    await press('s1', '{ArrowUp}');
    expect(props.onMove).toHaveBeenLastCalledWith({ id: 's1', version: 3, resourceId: null, start: ana.start, end: ana.end });
    expect(props.onMove).toHaveBeenCalledTimes(3);
  });

  it('moving up from the first person lands on "Turnos abiertos" (null) and an open shift moved down assigns it', async () => {
    const open: SchedulerShift = { ...ana, id: 'o1', resourceId: null, tone: 'open' };
    const { props } = setup({ shifts: [open] });
    await press('o1', '{ArrowDown}');
    expect(props.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'o1', resourceId: 'p0' }));
  });

  it('ArrowUp on the open row, or ArrowDown on the last row, does nothing', async () => {
    const open: SchedulerShift = { ...ana, id: 'o1', resourceId: null, tone: 'open' };
    const { props } = setup({ shifts: [open, { ...ana, id: 's2', resourceId: 'p1' }] });
    await press('o1', '{ArrowUp}');
    await press('s2', '{ArrowDown}');
    expect(props.onMove).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent('No se puede mover más en esa dirección');
  });

  it('does not move past the end of the visible timeline', async () => {
    // Sunday 22:00 to Monday 02:00 is the last visible window's end.
    const last: SchedulerShift = { ...ana, id: 'end', start: loc('2027-03-07', '22:00'), end: loc('2027-03-08', '02:00') };
    const { props } = setup({ shifts: [last] });
    await press('end', '{ArrowRight}');
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('every grid key is default-prevented on a focused shift, so the page does not scroll', () => {
    setup({ onDelete: vi.fn(noop) });
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', 'Delete']) {
      const event = createEvent.keyDown(shiftEl('s1'), { key });
      fireEvent(shiftEl('s1'), event);
      expect(event.defaultPrevented, key).toBe(true);
    }
  });

  it('Home and End move focus to the first and last shift of the same row', async () => {
    const late: SchedulerShift = { ...ana, id: 's2', start: loc('2027-03-01', '18:00'), end: loc('2027-03-01', '22:00') };
    const other: SchedulerShift = { ...ana, id: 'x', resourceId: 'p1' };
    setup({ shifts: [ana, late, other] });
    await press('s1', '{End}');
    expect(shiftEl('s2')).toHaveFocus();
    await press('s2', '{Home}');
    expect(shiftEl('s1')).toHaveFocus();
  });
});

describe('Shift+arrows resize, never shorter than one snap', () => {
  it('Shift+ArrowRight and Shift+ArrowLeft change the end edge by one snap', async () => {
    const { props } = setup();
    await press('s1', '{Shift>}{ArrowRight}{/Shift}');
    expect(props.onResize).toHaveBeenLastCalledWith({ id: 's1', version: 3, start: ana.start, end: loc('2027-03-01', '14:15') });
    // Second step is relative to the shown end (14:15), so it comes back to 14:00.
    await press('s1', '{Shift>}{ArrowLeft}{/Shift}');
    expect(props.onResize).toHaveBeenLastCalledWith({ id: 's1', version: 3, start: ana.start, end: ana.end });
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('Alt+Shift+arrows change the start edge by one snap (snap 30)', async () => {
    const { props } = setup({ snapMinutes: 30 });
    await press('s1', '{Alt>}{Shift>}{ArrowLeft}{/Shift}{/Alt}');
    expect(props.onResize).toHaveBeenLastCalledWith({ id: 's1', version: 3, start: loc('2027-03-01', '09:30'), end: ana.end });
    await press('s1', '{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}');
    expect(props.onResize).toHaveBeenLastCalledWith({ id: 's1', version: 3, start: ana.start, end: ana.end });
  });

  it('clamps at one snap: a one-snap shift cannot shrink, a start cannot pass its end', async () => {
    const tiny: SchedulerShift = { ...ana, end: loc('2027-03-01', '10:15') };
    const { props } = setup({ shifts: [tiny] });
    await press('s1', '{Shift>}{ArrowLeft}{/Shift}');
    await press('s1', '{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}');
    expect(props.onResize).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent('No se puede mover más en esa dirección');
  });

  it('min length is one snap at snap 30 too', async () => {
    const tiny: SchedulerShift = { ...ana, end: loc('2027-03-01', '10:30') };
    const { props } = setup({ shifts: [tiny], snapMinutes: 30 });
    await press('s1', '{Shift>}{ArrowLeft}{/Shift}');
    expect(props.onResize).not.toHaveBeenCalled();
  });
});

describe('Enter, Delete and Backspace', () => {
  it('Enter calls onSelect once (the browser click is suppressed)', async () => {
    const { props } = setup();
    await press('s1', '{Enter}');
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith('s1');
  });

  const dialog = () => screen.queryByRole('alertdialog');
  const yes = () => screen.getByRole('button', { name: 'Eliminar' });
  const no = () => screen.getByRole('button', { name: 'Cancelar' });

  it('Delete only asks: a confirmation opens with focus on "Cancelar" and nothing is deleted yet', async () => {
    const onDelete = vi.fn(noop);
    setup({ onDelete });
    await press('s1', '{Delete}');
    expect(onDelete).not.toHaveBeenCalled();
    expect(shiftEl('s1')).not.toBeNull();
    expect(dialog()).toHaveAccessibleName('Eliminar turno');
    expect(dialog()).toHaveAccessibleDescription('¿Eliminar el turno Mesero, lun 10:00–14:00, Ana?');
    expect(no()).toHaveFocus();
  });

  it('"Eliminar" calls onDelete once and hides the shift at once', async () => {
    let finish!: () => void;
    const onDelete = vi.fn(() => new Promise<void>((r) => (finish = r)));
    setup({ onDelete });
    await press('s1', '{Delete}');
    await userEvent.click(yes());
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith('s1');
    expect(shiftEl('s1')).toBeNull();
    expect(dialog()).toBeNull();
    finish();
    await waitFor(() => expect(status()).toHaveTextContent('Turno eliminado'));
  });

  it('"Cancelar" and Escape keep the shift and return focus to it', async () => {
    const onDelete = vi.fn(noop);
    setup({ onDelete });
    await press('s1', '{Delete}');
    await userEvent.click(no());
    expect(dialog()).toBeNull();
    await waitFor(() => expect(shiftEl('s1')).toHaveFocus());
    expect(status()).toHaveTextContent('Eliminación cancelada');

    await press('s1', '{Backspace}');
    expect(no()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(dialog()).toBeNull();
    await waitFor(() => expect(shiftEl('s1')).toHaveFocus());
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('Backspace asks too, and the keyboard alone can confirm (Shift+Tab to "Eliminar", Enter)', async () => {
    const onDelete = vi.fn(noop);
    setup({ onDelete });
    await press('s1', '{Backspace}');
    await userEvent.tab({ shift: true });
    expect(yes()).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onDelete).toHaveBeenCalledWith('s1');
  });

  it('does nothing when onDelete is absent', async () => {
    setup();
    await press('s1', '{Delete}');
    expect(dialog()).toBeNull();
    expect(shiftEl('s1')).not.toBeNull();
    expect(status().textContent).toBe('');
  });

  it('restores the shift and announces a Spanish message when onDelete rejects, without the raw error', async () => {
    const onDelete = vi.fn(() => Promise.reject(new Error('detalle interno 500')));
    setup({ onDelete });
    await press('s1', '{Delete}');
    await userEvent.click(yes());
    await waitFor(() => expect(status()).toHaveTextContent('No se pudo guardar el cambio'));
    expect(shiftEl('s1')).not.toBeNull();
    expect(status().textContent).not.toContain('detalle interno');
    expect(shiftEl('s1')).toHaveFocus();
  });

  it('after a successful delete, focus goes to the neighbouring shift', async () => {
    const second: SchedulerShift = { ...ana, id: 's2', start: loc('2027-03-01', '18:00'), end: loc('2027-03-01', '22:00') };
    const onDelete = vi.fn(noop);
    setup({ shifts: [ana, second], onDelete });
    await press('s1', '{Delete}');
    await userEvent.click(yes());
    await waitFor(() => expect(shiftEl('s2')).toHaveFocus());
    expect(shiftEl('s1')).toBeNull();
  });
});

describe('read-only and busy shifts', () => {
  it('a readOnly shift ignores move, resize and delete keys, but Enter still selects it', async () => {
    const onDelete = vi.fn(noop);
    const { props } = setup({ shifts: [{ ...ana, readOnly: true }], onDelete });
    await press('s1', '{ArrowRight}');
    await press('s1', '{ArrowDown}');
    await press('s1', '{Shift>}{ArrowRight}{/Shift}');
    await press('s1', '{Delete}');
    expect(props.onMove).not.toHaveBeenCalled();
    expect(props.onResize).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(shiftEl('s1')).not.toBeNull();
    await press('s1', '{Enter}');
    expect(props.onSelect).toHaveBeenCalledWith('s1');
  });

  it('busy turns editing keys off, Enter still selects', async () => {
    const onDelete = vi.fn(noop);
    const { props } = setup({ busy: true, onDelete });
    await press('s1', '{ArrowRight}');
    await press('s1', '{Shift>}{ArrowRight}{/Shift}');
    await press('s1', '{Delete}');
    expect(props.onMove).not.toHaveBeenCalled();
    expect(props.onResize).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    await press('s1', '{Enter}');
    expect(props.onSelect).toHaveBeenCalledWith('s1');
  });
});

describe('roving tabindex and focus', () => {
  it('exactly one shift has tabIndex 0: the first in visual order (open row first), then the last focused', async () => {
    const open: SchedulerShift = { ...ana, id: 'o1', resourceId: null, tone: 'open' };
    setup({ shifts: [ana, open] });
    const stops = () => [...document.querySelectorAll<HTMLElement>('[data-shift]')].filter((el) => el.tabIndex === 0);
    expect(stops().map((el) => el.dataset.shift)).toEqual(['o1']);
    expect(shiftEl('s1').tabIndex).toBe(-1);
    act(() => shiftEl('s1').focus());
    expect(stops().map((el) => el.dataset.shift)).toEqual(['s1']);
    expect(shiftEl('o1').tabIndex).toBe(-1);
  });

  it('the moved shift keeps focus after the move, in its new row', async () => {
    const { props } = setup();
    await press('s1', '{ArrowDown}');
    expect(props.onMove).toHaveBeenCalledTimes(1);
    expect(shiftEl('s1')).toHaveFocus();
    expect(shiftEl('s1').closest('[data-row]')).toHaveAttribute('data-row', 'p1');
    expect(shiftEl('s1').tabIndex).toBe(0);
  });

  it('a rejected move restores the shift and keeps focus on it', async () => {
    const { props } = setup({ onMove: vi.fn(() => Promise.reject(new Error('ocupado'))) });
    await press('s1', '{ArrowRight}');
    await waitFor(() => expect(status()).toHaveTextContent('No se pudo guardar el cambio'));
    expect(props.onMove).toHaveBeenCalledTimes(1);
    expect(shiftEl('s1')).toHaveFocus();
    expect(shiftEl('s1').closest('[data-row]')).toHaveAttribute('data-row', 'p0');
  });

  it('the grid has a single tab stop among shifts after a rerender with the same data', async () => {
    const { rerender, props } = setup();
    rerender(<Scheduler {...props} />);
    expect(document.querySelectorAll('[data-shift][tabindex="0"]')).toHaveLength(1);
  });
});

describe('live region and description', () => {
  it('announces a move with the new day, times and row name', async () => {
    setup();
    await press('s1', '{ArrowRight}');
    await waitFor(() => expect(status()).toHaveTextContent('Turno movido a lun 10:15–14:15, Ana'));
  });

  it('announces a move onto the open row by its name', async () => {
    setup();
    await press('s1', '{ArrowUp}');
    await waitFor(() => expect(status()).toHaveTextContent('Turno movido a lun 10:00–14:00, Turnos abiertos'));
  });

  it('announces a resize with the clock range', async () => {
    setup();
    await press('s1', '{Shift>}{ArrowRight}{/Shift}');
    await waitFor(() => expect(status()).toHaveTextContent('Turno ajustado a 10:00–14:15'));
  });

  it('announces a rejection in Spanish, not the raw error', async () => {
    setup({ onResize: vi.fn(() => Promise.reject(new Error('version conflict 409'))) });
    await press('s1', '{Shift>}{ArrowRight}{/Shift}');
    await waitFor(() => expect(status()).toHaveTextContent('No se pudo guardar el cambio'));
    expect(status().textContent).not.toContain('409');
  });

  it('repeats an identical message on the next key press', async () => {
    setup({ onMove: vi.fn(noop) });
    await press('s1', '{ArrowRight}');
    await waitFor(() => expect(status()).toHaveTextContent('Turno movido a lun 10:15–14:15, Ana'));
    const first = status().textContent;
    await press('s1', '{ArrowRight}');
    await waitFor(() => expect(status().textContent).not.toBe(first));
    expect(status()).toHaveTextContent('Turno movido a lun 10:30–14:30, Ana');
  });

  it('the grid is described by a visually hidden Spanish help text that names the keys', () => {
    setup();
    const grid = screen.getByRole('grid');
    const help = document.getElementById(grid.getAttribute('aria-describedby') ?? '');
    expect(help).not.toBeNull();
    expect(help).toHaveTextContent('Mayús');
    expect(help).toHaveTextContent('Alt');
    expect(help).toHaveTextContent('Suprimir');
    expect(help).toHaveClass('msu-sr-only');
  });
});
