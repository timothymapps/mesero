// @vitest-environment jsdom
// T1601: "Sugeridos" in the shift editor: the ranked list with reasons, keyboard and screen-reader names, one-click
// assign through the editor's submit, the Cubrir turnos link, and no suggestions for a booked gig.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SuggestionData } from './editor';
import { ShiftEditor } from './ShiftEditor';

const s = esPR.owner.schedule.suggestions;
const R = 'r1';

// Week of Mon 2027-03-01 (UTC−4). The form: Wednesday 5–11 p. m., Mesero.
const positions: PositionDto[] = [{ id: 'pos-server', restaurantId: R, code: 'SERVER', name: 'Mesero', archived: false }];
const member = (id: string, name: string): StaffDto => ({ staffId: id, userId: `u-${id}`, displayName: name, engagement: 'PERMANENT', status: 'ACTIVE' });
const staff = [member('ana', 'Ana Rivera'), member('val', 'Valeria Ortiz'), member('hec', 'Héctor Rosado')];
const evening = { startAt: '2027-03-03T18:00:00.000Z', endAt: '2027-03-04T04:00:00.000Z' };
const tuesday: ShiftDto = {
  id: 'val-tue',
  restaurantId: R,
  staffId: 'val',
  userId: null,
  staffName: 'Valeria Ortiz',
  positionId: 'pos-server',
  positionCode: 'SERVER',
  startAt: '2027-03-02T21:00:00.000Z',
  endAt: '2027-03-03T03:00:00.000Z',
  status: 'DRAFT',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
};
const data: SuggestionData = {
  shifts: [tuesday],
  weekStart: '2027-03-01',
  availability: {
    people: {
      ana: { shared: false, windows: [], busy: [] },
      val: { shared: true, windows: [evening], busy: [] },
      hec: { shared: true, windows: [evening], busy: [{ startAt: '2027-03-03T22:00:00.000Z', endAt: '2027-03-04T01:00:00.000Z' }] },
    },
    timeOff: [],
  },
  profiles: {},
};
const initial = { date: '2027-03-03', start: '17:00', end: '23:00', positionId: 'pos-server', resourceId: null };

function renderEditor(over: Partial<Parameters<typeof ShiftEditor>[0]> = {}) {
  const onSubmit = vi.fn();
  render(
    <ShiftEditor
      initial={initial}
      positions={positions}
      staff={staff}
      minDate="2027-03-01"
      maxDate="2027-03-07"
      busy={false}
      error={null}
      onSubmit={onSubmit}
      onClose={() => undefined}
      suggestions={data}
      gigHref={`/fill-gaps/${R}`}
      {...over}
    />,
  );
  return { onSubmit };
}

afterEach(cleanup);

describe('ShiftEditor Sugeridos (T1601)', () => {
  it('lists the ranked staff with their reasons; someone busy at that hour is left out', () => {
    renderEditor();
    expect(screen.getByRole('heading', { name: s.title })).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: s.listLabel })).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('p')?.textContent)).toEqual(['Valeria Ortiz', 'Ana Rivera']);
    expect(items[0]).toHaveTextContent('Disponible · 6 h esta semana');
    expect(items[1]).toHaveTextContent('Sin disponibilidad compartida · Sin horas esta semana');
    expect(screen.queryByText('Héctor Rosado', { selector: 'li p' })).not.toBeInTheDocument();
  });

  it('each button is named for the person and described by the reasons; one click assigns and saves', async () => {
    const { onSubmit } = renderEditor();
    const button = screen.getByRole('button', { name: s.assignTo('Valeria Ortiz') });
    expect(button).toHaveAccessibleDescription('Disponible · 6 h esta semana');
    await userEvent.click(button);
    expect(onSubmit).toHaveBeenCalledWith(
      { ...initial, resourceId: 'val' },
      { start: '2027-03-03T21:00:00.000Z', end: '2027-03-04T03:00:00.000Z' },
    );
    expect(screen.getByLabelText(esPR.owner.schedule.assigneeLabel)).toHaveValue('val');
  });

  it('works from the keyboard', async () => {
    const { onSubmit } = renderEditor();
    screen.getByRole('button', { name: s.assignTo('Ana Rivera') }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ resourceId: 'ana' }), expect.anything());
  });

  it('follows the form: invalid times ask for them; the gig link points to Cubrir turnos', async () => {
    renderEditor();
    expect(screen.getByRole('link', { name: s.gigLink })).toHaveAttribute('href', `/fill-gaps/${R}`);
    await userEvent.clear(screen.getByLabelText(esPR.owner.schedule.startLabel));
    expect(screen.getByText(s.needTimes)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: s.listLabel })).not.toBeInTheDocument();
  });

  it('the current assignee shows "Asignado" instead of a button', () => {
    const wed: ShiftDto = { ...tuesday, id: 'val-wed', startAt: '2027-03-03T21:00:00.000Z', endAt: '2027-03-04T03:00:00.000Z' };
    renderEditor({ shift: wed, initial: { ...initial, resourceId: 'val' }, suggestions: { ...data, shifts: [tuesday, wed] } });
    expect(screen.queryByRole('button', { name: s.assignTo('Valeria Ortiz') })).not.toBeInTheDocument();
    expect(screen.getByText(s.assigned)).toBeInTheDocument();
  });

  it('says so when nobody fits, and shows nothing for a booked gig or without data', () => {
    renderEditor({ staff: [staff[2]!] });
    expect(screen.getByText(s.empty)).toBeInTheDocument();
    cleanup();
    renderEditor({ shift: { ...tuesday, source: 'GIG' } });
    expect(screen.queryByRole('heading', { name: s.title })).not.toBeInTheDocument();
    cleanup();
    renderEditor({ suggestions: undefined });
    expect(screen.queryByRole('heading', { name: s.title })).not.toBeInTheDocument();
  });
});
