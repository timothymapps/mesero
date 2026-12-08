// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const decide = vi.hoisted(() => vi.fn());

vi.mock('./actions', () => ({
  cancelSwapAction: vi.fn(),
  cancelTimeOffAction: vi.fn(),
  decideSwapAction: vi.fn(),
  decideTimeOffAction: decide,
  requestSwapAction: vi.fn(),
  requestTimeOffAction: vi.fn(),
}));

import { DecisionNotice, RequestButton } from './RequestForms';

describe('owner decisions on Solicitudes del personal (T1818)', () => {
  afterEach(() => {
    cleanup();
    decide.mockReset();
  });

  function renderRow() {
    return render(
      <DecisionNotice>
        <ul>
          <li>
            <RequestButton kind="decideTimeOff" restaurantId="r1" id="t1" decision="APPROVED" label="Aprobar" variant="default" />
            <RequestButton kind="decideTimeOff" restaurantId="r1" id="t1" decision="DENIED" label="Rechazar" />
          </li>
        </ul>
      </DecisionNotice>,
    );
  }

  it('Aprobar shows "Aprobada." as a status line that outlives the row', async () => {
    decide.mockResolvedValue({ ok: true, key: 'approved' });
    renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Aprobada.');
  });

  it('Rechazar shows "Rechazada." as a status line', async () => {
    decide.mockResolvedValue({ ok: true, key: 'denied' });
    renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Rechazar' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Rechazada.'));
  });

  it('a failed decision shows its alert, not the success line', async () => {
    decide.mockResolvedValue({ ok: false, code: 'CONFLICT' });
    renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta solicitud ya se decidió');
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});
