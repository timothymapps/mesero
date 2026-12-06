// @vitest-environment jsdom
// T1602: the "Sugerir semana" preview. Rows with reasons, the unfilled shifts with "Publicar como gig" (T1603), labelled
// checkboxes (all ticked to start), unticking drops a row from what "Aplicar" hands back, Esc closes.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SuggestWeekDialog, type SuggestWeekDialogProps } from './SuggestWeekDialog';
import { postAsGigHref } from '../gig/post-as-gig';
import type { WeekSuggestionRow, WeekUnfilledShift } from './week-suggestions';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);

const copy = esPR.owner.schedule.suggestWeek;

const ana: WeekSuggestionRow = {
  shiftId: 'sat',
  version: 3,
  staffId: 'p-ana',
  name: 'Ana Rodríguez',
  startAt: '2026-12-12T21:00:00.000Z', // Sat 17:00 Puerto Rico
  endAt: '2026-12-13T03:00:00.000Z', // Sat 23:00
  positionName: 'Bartender',
  reasons: [
    { text: 'Disponible', tone: 'good' },
    { text: '18 h esta semana', tone: 'info' },
    { text: 'En su horario preferido', tone: 'good' },
  ],
};
const luis: WeekSuggestionRow = {
  shiftId: 'mon',
  version: 1,
  staffId: 'p-luis',
  name: 'Luis Pérez',
  startAt: '2026-12-07T14:00:00.000Z', // Mon 10:00
  endAt: '2026-12-07T22:00:00.000Z', // Mon 18:00
  positionName: 'Mesero/a',
  reasons: [{ text: 'Fuera de su disponibilidad', tone: 'warn' }],
};
const cook: WeekUnfilledShift = {
  shiftId: 'cook',
  restaurantId: 'r1',
  startAt: '2026-12-09T22:00:00.000Z',
  endAt: '2026-12-10T04:00:00.000Z',
  positionName: 'Cocinero/a',
  postable: true,
};
// Started or staffed shifts are not postable: listed, with no link.
const late: WeekUnfilledShift = { ...cook, shiftId: 'late', positionName: 'Bartender', postable: false };

function renderDialog(overrides: Partial<SuggestWeekDialogProps> = {}) {
  const props: SuggestWeekDialogProps = {
    rows: [ana, luis],
    unfilled: [cook],
    beyondHorizon: 0,
    busy: false,
    onApply: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<SuggestWeekDialog {...props} />);
  return props;
}

describe('SuggestWeekDialog (T1602)', () => {
  it('lists each proposal as a labelled, ticked checkbox with its reasons', () => {
    renderDialog();
    const anaBox = screen.getByRole('checkbox', { name: /Ana Rodríguez/ });
    expect(anaBox).toBeChecked();
    expect(anaBox).toHaveAccessibleName(/Bartender/);
    const row = anaBox.closest('[data-suggestion]') as HTMLElement;
    expect(within(row).getByText('Disponible')).toBeInTheDocument();
    expect(within(row).getByText('18 h esta semana')).toBeInTheDocument();
    expect(within(row).getByText('En su horario preferido')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Luis Pérez/ })).toBeChecked();
    expect(screen.getByRole('button', { name: copy.apply(2) })).toBeEnabled();
  });

  it('lists the unfilled shifts under "Nadie disponible", each with "Publicar como gig" for that shift', () => {
    renderDialog({ unfilled: [cook, late] });
    expect(screen.getByText(copy.unfilledTitle)).toBeInTheDocument();
    expect(screen.getByText(/Cocinero\/a/)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: copy.postGig });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', postAsGigHref('r1', 'cook'));
    expect(links[0]).toHaveAttribute('href', '/offers/r1?shift=cook');
    expect(document.querySelector('[data-unfilled="late"]')).not.toHaveTextContent(copy.postGig);
  });

  it('unticking a row means only the ticked rows are handed to Aplicar', async () => {
    const user = userEvent.setup();
    const props = renderDialog();
    await user.click(screen.getByRole('checkbox', { name: /Luis Pérez/ }));
    expect(screen.getByRole('checkbox', { name: /Luis Pérez/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: copy.apply(1) })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: copy.apply(1) }));
    expect(props.onApply).toHaveBeenCalledTimes(1);
    expect(props.onApply).toHaveBeenCalledWith([ana]);
  });

  it('with every row unticked, Aplicar is disabled', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('checkbox', { name: /Ana Rodríguez/ }));
    await user.click(screen.getByRole('checkbox', { name: /Luis Pérez/ }));
    expect(screen.getByRole('button', { name: copy.apply(0) })).toBeDisabled();
  });

  it('Esc and "Volver al horario" close without applying anything', async () => {
    const user = userEvent.setup();
    const props = renderDialog();
    await user.keyboard('{Escape}');
    expect(props.onClose).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: copy.back }));
    expect(props.onApply).not.toHaveBeenCalled();
  });

  it('with no proposals it says so and still offers the unfilled shifts', () => {
    renderDialog({ rows: [], unfilled: [cook] });
    expect(screen.getByText(copy.none)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: copy.postGig })).toHaveAttribute('href', '/offers/r1?shift=cook');
  });
});
