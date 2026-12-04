// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ renamePositionAction: vi.fn(), setPositionArchivedAction: vi.fn() }));
vi.mock('./actions', () => ({
  renamePositionAction: mocks.renamePositionAction,
  setPositionArchivedAction: mocks.setPositionArchivedAction,
}));

import { PositionRow } from './PositionRow';

const R = '11111111-1111-4111-8111-111111111111';
const P = '22222222-2222-4222-8222-222222222222';
const active = { id: P, restaurantId: R, code: 'BARTENDER' as const, name: 'Barra', archived: false };

function fieldsOf(call: number, mock: typeof mocks.renamePositionAction): Record<string, string> {
  const fd = mock.mock.calls[call]?.[1] as FormData;
  return Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
}

describe('PositionRow', () => {
  beforeEach(() => {
    mocks.renamePositionAction.mockReset();
    mocks.setPositionArchivedAction.mockReset();
  });
  afterEach(() => cleanup());

  it('shows the Spanish code label, the custom name and the archive note on an active row', () => {
    render(<PositionRow restaurantId={R} position={active} />);
    expect(screen.getByText('Barra')).toBeInTheDocument();
    expect(screen.getByText('Bartender')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archivar' })).toBeInTheDocument();
    expect(screen.getByText('Los turnos que ya tienen este puesto lo conservan.')).toBeInTheDocument();
  });

  it('renames with the position id and the new name', async () => {
    mocks.renamePositionAction.mockResolvedValue({ ok: true, key: 'renamed' });
    const user = userEvent.setup();
    render(<PositionRow restaurantId={R} position={active} />);
    const input = screen.getByLabelText('Nombre del puesto');
    await user.clear(input);
    await user.type(input, 'Barra principal');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(screen.getByText('Nombre guardado.')).toBeInTheDocument());
    expect(fieldsOf(0, mocks.renamePositionAction)).toEqual({ restaurantId: R, positionId: P, name: 'Barra principal' });
  });

  it('archives an active position with archived=true', async () => {
    mocks.setPositionArchivedAction.mockResolvedValue({ ok: true, key: 'archived' });
    const user = userEvent.setup();
    render(<PositionRow restaurantId={R} position={active} />);
    await user.click(screen.getByRole('button', { name: 'Archivar' }));

    await waitFor(() => expect(screen.getByText('Puesto archivado.')).toBeInTheDocument());
    expect(fieldsOf(0, mocks.setPositionArchivedAction)).toEqual({ restaurantId: R, positionId: P, archived: 'true' });
  });

  it('restores an archived position with archived=false and no archive note', async () => {
    mocks.setPositionArchivedAction.mockResolvedValue({ ok: true, key: 'restored' });
    const user = userEvent.setup();
    render(<PositionRow restaurantId={R} position={{ ...active, archived: true }} />);
    expect(screen.queryByText('Los turnos que ya tienen este puesto lo conservan.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restaurar' }));

    await waitFor(() => expect(screen.getByText('Puesto restaurado.')).toBeInTheDocument());
    expect(fieldsOf(0, mocks.setPositionArchivedAction)).toEqual({ restaurantId: R, positionId: P, archived: 'false' });
  });

  it('shows the duplicate message when a rename conflicts', async () => {
    mocks.renamePositionAction.mockResolvedValue({ ok: false, code: 'CONFLICT' });
    const user = userEvent.setup();
    render(<PositionRow restaurantId={R} position={active} />);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un puesto con ese nombre.');
  });
});
