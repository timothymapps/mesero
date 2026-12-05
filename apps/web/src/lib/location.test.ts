import { describe, expect, it } from 'vitest';
import { addressText, isInPuertoRico, mapsUrl, parseCoordinate, splitCoordinatePair } from './location';

const loc = {
  townCode: 'SAN_JUAN',
  addressLine: 'Calle Luna 12',
  addressLine2: 'Local 3',
  zipCode: '00901',
  latitude: 18.4655,
  longitude: -66.1057,
};

describe('restaurant location helpers (T1500)', () => {
  it('Puerto Rico box: main island, Vieques and Culebra in; Florida and the DR out', () => {
    expect(isInPuertoRico(18.4655, -66.1057)).toBe(true); // San Juan
    expect(isInPuertoRico(18.0119, -66.6141)).toBe(true); // Ponce
    expect(isInPuertoRico(18.1263, -65.44)).toBe(true); // Vieques
    expect(isInPuertoRico(18.3036, -65.3)).toBe(true); // Culebra
    expect(isInPuertoRico(25.7617, -80.1918)).toBe(false); // Miami
    expect(isInPuertoRico(18.4861, -69.9312)).toBe(false); // Santo Domingo
  });

  it('parses typed and pasted coordinates', () => {
    expect(parseCoordinate('')).toBeNull();
    expect(parseCoordinate('  ')).toBeNull();
    expect(parseCoordinate(undefined)).toBeNull();
    expect(parseCoordinate('18.4655')).toBe(18.4655);
    expect(parseCoordinate('-66.1057°')).toBe(-66.1057);
    expect(parseCoordinate(-66.1)).toBe(-66.1);
    expect(parseCoordinate('18,4655')).toBeNaN();
    expect(parseCoordinate('1e2')).toBeNaN();
    expect(splitCoordinatePair('18.4655, -66.1057')).toEqual({ latitude: '18.4655', longitude: '-66.1057' });
    expect(splitCoordinatePair('18.4655 -66.1057')).toEqual({ latitude: '18.4655', longitude: '-66.1057' });
    expect(splitCoordinatePair('Calle Luna 12')).toBeNull();
  });

  it('"Abrir en mapas": the pin wins, else the address text, else nothing', () => {
    expect(mapsUrl(loc)).toBe('https://www.google.com/maps/search/?api=1&query=18.465500,-66.105700');
    const addressOnly = { ...loc, latitude: null, longitude: null };
    expect(addressText(addressOnly)).toBe('Calle Luna 12, Local 3, San Juan, PR 00901');
    expect(mapsUrl(addressOnly)).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Calle Luna 12, Local 3, San Juan, PR 00901')}`,
    );
    expect(mapsUrl({ ...addressOnly, addressLine: null })).toBeNull();
  });
});
