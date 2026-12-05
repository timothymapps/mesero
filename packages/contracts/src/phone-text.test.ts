// T1705 review: a phone number in free text (the worker's "Sobre mí") is refused on save and masked on output.
import { describe, expect, it } from 'vitest';
import { containsPhoneNumber, maskPhoneNumbers } from './phone-text';

describe('containsPhoneNumber: phone numbers in text', () => {
  it.each([
    '787-555-0100',
    '787.555.0100',
    '787 555 0100',
    '(787) 555-0100',
    '7875550100',
    '555-0100',
    '+1 787 555 0100',
    '+1(787)555-0100',
    '+17875550100',
    'llámame al 787 555 0100 después de las 5',
    'Mi número es 787-555-0100.',
    '+1 555',
  ])('flags %s', (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
  });

  it.each([
    ['a short number', '5 años'],
    ['years and a year range', '2019-2023'],
    ['a range with spaces', 'Trabajé de 2019 a 2023 y luego 2024'],
    ['a year range with spaces around the dash', 'Desde 2019 - 2023'],
    ['an ISO date', '2026-12-05'],
    ['a day-first date with dots', '05.12.26'],
    ['a slash date', '05/12/2026'],
    ['a price', 'Cobro 12.50 la hora'],
    ['a time range', 'Disponible de 10:30 a 11:00'],
    ['a ratio', 'Trabajo 24/7 en temporada'],
    ['a count with a word after it', 'Cociné para 120 personas en 2 fiestas'],
    ['years and numbers mixed with words', 'Tengo 15 años y 2 hijos; desde 2019'],
    ['an empty text', ''],
    ['plain text', 'Me gusta la cocina criolla y los mariscos.'],
  ])('passes %s: %s', (_name, text) => {
    expect(containsPhoneNumber(text)).toBe(false);
  });
});

describe('maskPhoneNumbers: output masking of a stored bio', () => {
  it('replaces each phone-like run with •••, keeps the rest of the text', () => {
    expect(maskPhoneNumbers('Llámame al 787-555-0100, gracias')).toBe('Llámame al •••, gracias');
    expect(maskPhoneNumbers('Escríbeme al +1 (787) 555 0100.')).toBe('Escríbeme al •••.');
    expect(maskPhoneNumbers('Dos: (787) 555-0100 y 7875550199')).toBe('Dos: ••• y •••');
  });

  it('leaves text without a phone unchanged, years and short numbers included', () => {
    expect(maskPhoneNumbers('Tengo 5 años, 2019-2023 en cocina')).toBe('Tengo 5 años, 2019-2023 en cocina');
    expect(maskPhoneNumbers('Sin teléfono aquí.')).toBe('Sin teléfono aquí.');
  });

  it('a masked text no longer carries a phone', () => {
    const masked = maskPhoneNumbers('Tel 787 555 0100 o +1 787 555 0199');
    expect(containsPhoneNumber(masked)).toBe(false);
    expect(masked).not.toMatch(/\d{3}/);
  });
});
