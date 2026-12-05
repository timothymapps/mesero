// @vitest-environment jsdom
// Restaurant location in RestaurantForm (T1500): a full address or a pin inside Puerto Rico is required, both is fine.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createRestaurant: vi.fn(), updateRestaurant: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('../../actions/restaurants', () => ({ createRestaurant: mocks.createRestaurant, updateRestaurant: mocks.updateRestaurant }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));

import { RestaurantForm } from './RestaurantForm';
import { createRestaurantInputSchema, restaurantFormSchema, updateRestaurantInputSchema, type RestaurantFormValues } from './restaurantSchemas';

const F = esPR.owner.form;
const L = esPR.location.form;
const V = esPR.location.validation;

const BASE: RestaurantFormValues = {
  name: 'La Fonda',
  townCode: 'SAN_JUAN',
  addressLine: '',
  addressLine2: '',
  zipCode: '',
  latitude: '',
  longitude: '',
  description: '',
  tipPolicy: 'INDIVIDUAL',
  tipNote: '',
  isListed: false,
  cuisineTypes: [],
};

async function startCreate() {
  const user = userEvent.setup();
  render(<RestaurantForm mode="create" />);
  await user.type(screen.getByLabelText(F.nameLabel), 'La Fonda');
  await user.selectOptions(screen.getByLabelText(F.townLabel), 'SAN_JUAN');
  return user;
}

describe('RestaurantForm location (T1500)', () => {
  beforeEach(() => {
    mocks.createRestaurant.mockReset().mockResolvedValue({ ok: true, restaurantId: 'r9', slug: 'x-abcd' });
    mocks.updateRestaurant.mockReset().mockResolvedValue({ ok: true, restaurantId: 'r1' });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('address only: sends the full address and no pin', async () => {
    const user = await startCreate();
    await user.type(screen.getByLabelText(L.addressLine), 'Calle Luna 12');
    await user.type(screen.getByLabelText(L.addressLine2), 'Local 3');
    await user.type(screen.getByLabelText(L.zipCode), '00901');
    await user.click(screen.getByRole('button', { name: F.createSubmit }));
    await waitFor(() =>
      expect(mocks.createRestaurant).toHaveBeenCalledWith(
        expect.objectContaining({ addressLine: 'Calle Luna 12', addressLine2: 'Local 3', zipCode: '00901', latitude: '', longitude: '' }),
      ),
    );
  });

  it('pin only: pasting "lat, lng" fills both boxes and the pin can be checked on the map', async () => {
    const user = await startCreate();
    fireEvent.paste(screen.getByLabelText(L.latitude), { clipboardData: { getData: () => '18.4655, -66.1057' } });
    expect(screen.getByLabelText(L.latitude)).toHaveValue('18.4655');
    expect(screen.getByLabelText(L.longitude)).toHaveValue('-66.1057');
    expect(screen.getByRole('link', { name: L.checkPin })).toHaveAttribute(
      'href',
      'https://www.google.com/maps/search/?api=1&query=18.465500,-66.105700',
    );
    await user.click(screen.getByRole('button', { name: F.createSubmit }));
    await waitFor(() =>
      expect(mocks.createRestaurant).toHaveBeenCalledWith(expect.objectContaining({ addressLine: '', latitude: '18.4655', longitude: '-66.1057' })),
    );
  });

  it('neither: an error asks for the address or the pin, nothing is sent', async () => {
    const user = await startCreate();
    await user.click(screen.getByRole('button', { name: F.createSubmit }));
    expect(await screen.findByText(V.required)).toBeInTheDocument();
    expect(screen.getByLabelText(L.addressLine)).toHaveAttribute('aria-invalid', 'true');
    expect(mocks.createRestaurant).not.toHaveBeenCalled();
  });

  it('address without ZIP: asks for the ZIP', async () => {
    const user = await startCreate();
    await user.type(screen.getByLabelText(L.addressLine), 'Calle Luna 12');
    await user.click(screen.getByRole('button', { name: F.createSubmit }));
    expect(await screen.findByText(V.zipRequired)).toBeInTheDocument();
    expect(mocks.createRestaurant).not.toHaveBeenCalled();
  });

  it('pin outside Puerto Rico: refused, and no map link is offered', async () => {
    const user = await startCreate();
    await user.type(screen.getByLabelText(L.latitude), '40.7128');
    await user.type(screen.getByLabelText(L.longitude), '-74.0060');
    expect(screen.queryByRole('link', { name: L.checkPin })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: F.createSubmit }));
    expect(await screen.findByText(V.pinOutside)).toBeInTheDocument();
    expect(mocks.createRestaurant).not.toHaveBeenCalled();
  });

  it('"Usar mi ubicación actual" places the pin from the browser', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) =>
      ok({ coords: { latitude: 18.2208, longitude: -66.5901 } } as GeolocationPosition),
    );
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
    const user = await startCreate();
    await user.click(screen.getByRole('button', { name: L.useMyLocation }));
    expect(screen.getByLabelText(L.latitude)).toHaveValue('18.220800');
    expect(screen.getByLabelText(L.longitude)).toHaveValue('-66.590100');
    expect(screen.getByRole('status')).toHaveTextContent(L.located);
    await user.click(screen.getByRole('button', { name: L.clearPin }));
    expect(screen.getByLabelText(L.latitude)).toHaveValue('');
  });

  it('"Usar mi ubicación actual" explains a refusal', async () => {
    const getCurrentPosition = vi.fn((_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1 } as GeolocationPositionError));
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
    const user = await startCreate();
    await user.click(screen.getByRole('button', { name: L.useMyLocation }));
    expect(screen.getByRole('alert')).toHaveTextContent(L.geoError);
  });

  it('Configuración shows the saved location', () => {
    render(
      <RestaurantForm
        mode="edit"
        restaurantId="r1"
        defaultValues={{ ...BASE, addressLine: 'Calle Luna 12', zipCode: '00901', latitude: '18.4655', longitude: '-66.1057' }}
      />,
    );
    expect(screen.getByLabelText(L.addressLine)).toHaveValue('Calle Luna 12');
    expect(screen.getByLabelText(L.latitude)).toHaveValue('18.4655');
  });
});

describe('restaurant schemas: location (T1500)', () => {
  it('form schema: address only, pin only and both are valid; neither, bad ZIP, half a pin and outside PR are not', () => {
    expect(restaurantFormSchema.safeParse({ ...BASE, addressLine: 'Calle Luna 12', zipCode: '00901' }).success).toBe(true);
    expect(restaurantFormSchema.safeParse({ ...BASE, latitude: '18.4655', longitude: '-66.1057' }).success).toBe(true);
    expect(
      restaurantFormSchema.safeParse({ ...BASE, addressLine: 'Calle Luna 12', zipCode: '00901-1234', latitude: '18.1', longitude: '-65.4' }).success,
    ).toBe(true);
    const issue = (values: Partial<RestaurantFormValues>) => {
      const r = restaurantFormSchema.safeParse({ ...BASE, ...values });
      return r.success ? null : r.error.issues.map((i) => [i.path.join('.'), i.message]);
    };
    expect(issue({})).toEqual([['addressLine', V.required]]);
    expect(issue({ addressLine: 'Calle Luna 12' })).toEqual([['zipCode', V.zipRequired]]);
    expect(issue({ addressLine: 'Calle Luna 12', zipCode: '10001' })).toEqual([['zipCode', V.zipCode]]);
    expect(issue({ latitude: '18.4' })).toEqual([['longitude', V.pinIncomplete]]);
    expect(issue({ latitude: 'abc', longitude: '-66.1' })).toEqual([['latitude', V.pinIncomplete]]);
    expect(issue({ latitude: '40.7128', longitude: '-74.006' })).toEqual([['latitude', V.pinOutside]]);
    // A pin outside PR does not count, even with a full address next to it.
    expect(issue({ addressLine: 'Calle Luna 12', zipCode: '00901', latitude: '18.4', longitude: '-70' })).toEqual([['latitude', V.pinOutside]]);
  });

  it('create action schema: requires a location and turns the pin into numbers (6 decimals)', () => {
    const base = { name: 'La Fonda', townCode: 'SAN_JUAN' };
    expect(createRestaurantInputSchema.safeParse(base).success).toBe(false);
    const pin = createRestaurantInputSchema.parse({ ...base, latitude: '18.46551234', longitude: -66.1057, addressLine: '' });
    expect(pin).toMatchObject({ latitude: 18.465512, longitude: -66.1057, addressLine: null });
    const address = createRestaurantInputSchema.parse({ ...base, addressLine: ' Calle Luna 12 ', zipCode: '00901', latitude: '', longitude: '' });
    expect(address).toMatchObject({ addressLine: 'Calle Luna 12', zipCode: '00901', latitude: null, longitude: null });
  });

  it('update action schema: other partial updates skip the check; any location key checks the whole set', () => {
    expect(updateRestaurantInputSchema.safeParse({ name: 'Nuevo nombre' }).success).toBe(true);
    expect(updateRestaurantInputSchema.safeParse({ zipCode: '00901' }).success).toBe(false);
    expect(updateRestaurantInputSchema.safeParse({ addressLine: null, zipCode: null, latitude: null, longitude: null }).success).toBe(false);
    expect(updateRestaurantInputSchema.safeParse({ addressLine: '', latitude: '18.2', longitude: '-66.5' }).success).toBe(true);
    expect(updateRestaurantInputSchema.safeParse({ latitude: '19.5', longitude: '-66.5' }).success).toBe(false);
  });
});
