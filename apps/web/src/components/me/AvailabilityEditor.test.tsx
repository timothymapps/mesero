// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvailabilityRuleInput } from '@mesero/contracts';
import { AvailabilityEditor } from './AvailabilityEditor';

const mocks = vi.hoisted(() => ({ replaceMyRules: vi.fn() }));

vi.mock('./actions', () => ({ replaceMyRules: mocks.replaceMyRules }));

const PR = 'America/Puerto_Rico';

describe('AvailabilityEditor', () => {
  beforeEach(() => {
    mocks.replaceMyRules.mockReset();
    mocks.replaceMyRules.mockResolvedValue({ ok: true, data: { rules: [], sharedWith: [] } });
  });

  afterEach(() => {
    cleanup();
  });

  it('adds a weekly rule and submits it', async () => {
    const user = userEvent.setup();
    render(<AvailabilityEditor initialRules={[]} />);

    await user.click(screen.getByRole('button', { name: 'Agregar horario' }));
    await user.selectOptions(screen.getByLabelText('Día'), '2');
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '09:30' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '17:00' } });
    await user.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(mocks.replaceMyRules).toHaveBeenCalledWith([
      { kind: 'WEEKLY', weekday: 2, startMinute: 570, endMinute: 1020, timezone: PR },
    ]);
    expect(await screen.findByRole('status')).toHaveTextContent('Disponibilidad guardada.');
  });

  it('removes a rule before submitting', async () => {
    const user = userEvent.setup();
    const initial: AvailabilityRuleInput[] = [
      { kind: 'WEEKLY', weekday: 0, startMinute: 480, endMinute: 720 },
      { kind: 'WEEKLY', weekday: 4, startMinute: 1080, endMinute: 1380 },
    ];
    render(<AvailabilityEditor initialRules={initial} />);

    await user.click(screen.getAllByRole('button', { name: 'Quitar' })[0] as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(mocks.replaceMyRules).toHaveBeenCalledWith([
      { kind: 'WEEKLY', weekday: 4, startMinute: 1080, endMinute: 1380, timezone: PR },
    ]);
  });

  it('keeps one-off rules untouched when submitting', async () => {
    const user = userEvent.setup();
    const oneOff: AvailabilityRuleInput = {
      kind: 'ONE_OFF',
      startAt: '2026-12-24T12:00:00.000Z',
      endAt: '2026-12-24T20:00:00.000Z',
    };
    render(<AvailabilityEditor initialRules={[oneOff]} />);

    await user.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(mocks.replaceMyRules).toHaveBeenCalledWith([oneOff]);
  });

  it('treats an end of 00:00 as the end of the day', async () => {
    const user = userEvent.setup();
    render(<AvailabilityEditor initialRules={[{ kind: 'WEEKLY', weekday: 5, startMinute: 1200, endMinute: 1440 }]} />);

    await user.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(mocks.replaceMyRules).toHaveBeenCalledWith([
      { kind: 'WEEKLY', weekday: 5, startMinute: 1200, endMinute: 1440, timezone: PR },
    ]);
  });

  it('does not submit when a range ends before it starts', async () => {
    const user = userEvent.setup();
    render(<AvailabilityEditor initialRules={[{ kind: 'WEEKLY', weekday: 1, startMinute: 600, endMinute: 900 }]} />);

    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '08:00' } });
    await user.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(mocks.replaceMyRules).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('La hora de fin debe ser posterior a la hora de inicio.');
  });

  it('shows the Spanish message for a failed save', async () => {
    const user = userEvent.setup();
    mocks.replaceMyRules.mockResolvedValue({ ok: false, code: 'UNAVAILABLE' });
    render(<AvailabilityEditor initialRules={[]} />);

    await user.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El calendario no está disponible ahora. Intenta de nuevo en unos minutos.',
    );
  });
});
