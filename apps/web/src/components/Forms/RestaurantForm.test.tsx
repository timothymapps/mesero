// @vitest-environment jsdom
// "Tipos de cocina" in RestaurantForm (T1700): Crear restaurante and Configuración send the chosen codes, at most 5.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createRestaurant: vi.fn(), updateRestaurant: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('../../actions/restaurants', () => ({ createRestaurant: mocks.createRestaurant, updateRestaurant: mocks.updateRestaurant }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));

import { RestaurantForm } from './RestaurantForm';
import { restaurantFormSchema, updateRestaurantInputSchema, type RestaurantFormValues } from './restaurantSchemas';

const F = esPR.owner.form;
const L = esPR.location.form;

/** T1500: Crear restaurante needs a location; these tests give the full address. */
async function fillAddress(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(L.addressLine), 'Calle Marina 1');
  await user.type(screen.getByLabelText(L.zipCode), '00731');
}

const EDIT_VALUES: RestaurantFormValues = {
  name: 'La Fonda',
  townCode: 'PONCE',
  addressLine: 'Calle Marina 1',
  addressLine2: '',
  zipCode: '00731',
  latitude: '',
  longitude: '',
  description: '',
  tipPolicy: 'INDIVIDUAL',
  tipNote: '',
  isListed: true,
  cuisineTypes: ['MARISCOS'],
};

describe('RestaurantForm cuisine types (T1700)', () => {
  beforeEach(() => {
    mocks.createRestaurant.mockReset().mockResolvedValue({ ok: true, restaurantId: 'r9', slug: 'x-abcd' });
    mocks.updateRestaurant.mockReset().mockResolvedValue({ ok: true, restaurantId: 'r1' });
  });
  afterEach(() => cleanup());

  it('Crear restaurante: optional, sends [] when none are picked', async () => {
    const user = userEvent.setup();
    render(<RestaurantForm mode="create" />);
    await user.type(screen.getByLabelText(F.nameLabel), 'La Fonda');
    await user.selectOptions(screen.getByLabelText(F.townLabel), 'PONCE');
    await fillAddress(user);
    await user.click(screen.getByRole('button', { name: F.createSubmit }));
    await waitFor(() => expect(mocks.createRestaurant).toHaveBeenCalledWith(expect.objectContaining({ cuisineTypes: [] })));
  });

  it('Crear restaurante: sends the picked codes', async () => {
    const user = userEvent.setup();
    render(<RestaurantForm mode="create" />);
    await user.type(screen.getByLabelText(F.nameLabel), 'La Fonda');
    await user.selectOptions(screen.getByLabelText(F.townLabel), 'PONCE');
    await fillAddress(user);
    const group = screen.getByRole('group', { name: F.cuisineLabel });
    await user.click(within(group).getByRole('checkbox', { name: 'Comida criolla' }));
    await user.click(within(group).getByRole('checkbox', { name: 'Parrilla / asador' }));
    await user.click(screen.getByRole('button', { name: F.createSubmit }));
    await waitFor(() => expect(mocks.createRestaurant).toHaveBeenCalledWith(expect.objectContaining({ cuisineTypes: ['CRIOLLA', 'PARRILLA'] })));
  });

  it('Configuración: shows the saved cuisines, disables a 6th and saves the change', async () => {
    const user = userEvent.setup();
    render(<RestaurantForm mode="edit" restaurantId="r1" defaultValues={EDIT_VALUES} />);
    const group = screen.getByRole('group', { name: F.cuisineLabel });
    expect(within(group).getByRole('checkbox', { name: 'Mariscos' })).toBeChecked();
    for (const name of ['Comida criolla', 'Bar y coctelería', 'Fusión', 'Italiana']) {
      await user.click(within(group).getByRole('checkbox', { name }));
    }
    expect(within(group).getByRole('checkbox', { name: 'Mexicana' })).toBeDisabled();
    expect(group).toHaveTextContent(esPR.common.cuisine.max);
    await user.click(screen.getByRole('button', { name: F.saveSubmit }));
    await waitFor(() =>
      expect(mocks.updateRestaurant).toHaveBeenCalledWith(
        'r1',
        expect.objectContaining({ cuisineTypes: ['MARISCOS', 'CRIOLLA', 'BAR', 'FUSION', 'ITALIANA'] }),
      ),
    );
  });

  it('shows a server field error for cuisineTypes in Spanish', async () => {
    mocks.updateRestaurant.mockResolvedValue({ ok: false, error: esPR.owner.errors.invalid, fieldErrors: { cuisineTypes: [esPR.owner.validation.cuisineTypes] } });
    const user = userEvent.setup();
    render(<RestaurantForm mode="edit" restaurantId="r1" defaultValues={EDIT_VALUES} />);
    await user.click(screen.getByRole('button', { name: F.saveSubmit }));
    const group = screen.getByRole('group', { name: F.cuisineLabel });
    expect(await within(group).findByRole('alert')).toHaveTextContent(esPR.owner.validation.cuisineTypes);
  });
});

describe('restaurant schemas: cuisine types (T1700)', () => {
  it('the form schema refuses more than 5 and unknown codes', () => {
    expect(restaurantFormSchema.safeParse({ ...EDIT_VALUES, cuisineTypes: ['CRIOLLA', 'TIPICA', 'BAR', 'FUSION', 'ITALIANA'] }).success).toBe(true);
    expect(restaurantFormSchema.safeParse({ ...EDIT_VALUES, cuisineTypes: ['CRIOLLA', 'TIPICA', 'BAR', 'FUSION', 'ITALIANA', 'MEXICANA'] }).success).toBe(false);
    expect(restaurantFormSchema.safeParse({ ...EDIT_VALUES, cuisineTypes: ['SUSHI'] }).success).toBe(false);
  });

  it('the action schema drops repeats and leaves the field out when it is not sent', () => {
    expect(updateRestaurantInputSchema.parse({ cuisineTypes: ['BAR', 'BAR'] }).cuisineTypes).toEqual(['BAR']);
    expect(updateRestaurantInputSchema.parse({ name: 'La Fonda' })).not.toHaveProperty('cuisineTypes');
  });
});
