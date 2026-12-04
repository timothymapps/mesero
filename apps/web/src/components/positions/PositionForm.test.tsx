// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createPositionAction: vi.fn() }));
vi.mock('./actions', () => ({ createPositionAction: mocks.createPositionAction }));

import { PositionForm } from './PositionForm';

describe('PositionForm', () => {
  beforeEach(() => {
    mocks.createPositionAction.mockReset();
  });
  afterEach(() => cleanup());

  it('defaults the name to the selected code label and follows the code until the owner types a name', async () => {
    const user = userEvent.setup();
    render(<PositionForm restaurantId="r1" />);
    const name = screen.getByLabelText('Nombre del puesto') as HTMLInputElement;
    expect(name.value).toBe('Mesero/a');

    await user.selectOptions(screen.getByLabelText('Tipo de puesto'), 'BARTENDER');
    expect(name.value).toBe('Bartender');

    await user.clear(name);
    await user.type(name, 'Barra principal');
    await user.selectOptions(screen.getByLabelText('Tipo de puesto'), 'COOK');
    expect(name.value).toBe('Barra principal');
  });

  it('lists all eight codes with their Spanish labels', () => {
    render(<PositionForm restaurantId="r1" />);
    const options = within(screen.getByLabelText('Tipo de puesto')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Mesero/a',
      'Ayudante de mesero',
      'Anfitrión/a',
      'Bartender',
      'Cocinero/a',
      'Lavaplatos',
      'Gerente',
      'Otro',
    ]);
  });

  it('submits the restaurant, code and name, and confirms a created position', async () => {
    mocks.createPositionAction.mockResolvedValue({ ok: true, key: 'created' });
    const user = userEvent.setup();
    render(<PositionForm restaurantId="r1" />);
    await user.selectOptions(screen.getByLabelText('Tipo de puesto'), 'HOST');
    await user.click(screen.getByRole('button', { name: 'Agregar puesto' }));

    await waitFor(() => expect(screen.getByText('Puesto agregado.')).toBeInTheDocument());
    const fd = mocks.createPositionAction.mock.calls[0]?.[1] as FormData;
    expect(fd.get('restaurantId')).toBe('r1');
    expect(fd.get('code')).toBe('HOST');
    expect(fd.get('name')).toBe('Anfitrión/a');
  });

  it('shows the duplicate message on CONFLICT', async () => {
    mocks.createPositionAction.mockResolvedValue({ ok: false, code: 'CONFLICT' });
    const user = userEvent.setup();
    render(<PositionForm restaurantId="r1" />);
    await user.click(screen.getByRole('button', { name: 'Agregar puesto' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un puesto con ese nombre.');
  });
});

import { within } from '@testing-library/react';
