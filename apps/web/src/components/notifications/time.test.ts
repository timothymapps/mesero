import { describe, expect, it } from 'vitest';
import { parsePreferencesForm } from './preferences';
import { minutesToTime, timeToMinutes } from './time';

function form(values: Record<string, string>, checked: string[] = []): FormData {
  const fd = new FormData();
  for (const c of checked) fd.set(c, 'on');
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe('quiet-hours minutes', () => {
  it('converts HH:MM to minutes after midnight and back', () => {
    expect(timeToMinutes('22:30')).toBe(1350);
    expect(timeToMinutes('00:00')).toBe(0);
    expect(timeToMinutes('23:59')).toBe(1439);
    expect(minutesToTime(1350)).toBe('22:30');
    expect(minutesToTime(420)).toBe('07:00');
    expect(minutesToTime(null)).toBe('');
  });

  it('empty or malformed input is null', () => {
    expect(timeToMinutes('')).toBeNull();
    expect(timeToMinutes('24:00')).toBeNull();
    expect(timeToMinutes('9:5')).toBeNull();
  });

  it('both fields empty means no quiet hours; the switches map to channel booleans', () => {
    const parsed = parsePreferencesForm(form({ EMAIL: 'false' }, ['PUSH']));
    expect(parsed).toEqual({
      ok: true,
      body: { channels: { PUSH: true, SMS: false, EMAIL: false }, quietHours: null },
    });
  });

  it('a full window is saved as minutes; EMAIL defaults to on when the hidden field is absent', () => {
    const parsed = parsePreferencesForm(form({ quietFrom: '22:00', quietTo: '07:00' }, ['SMS']));
    expect(parsed).toEqual({
      ok: true,
      body: { channels: { PUSH: false, SMS: true, EMAIL: true }, quietHours: { startMinute: 1320, endMinute: 420 } },
    });
  });

  it('one field filled is a validation error', () => {
    expect(parsePreferencesForm(form({ quietFrom: '22:00', quietTo: '' }))).toEqual({ ok: false, code: 'VALIDATION' });
    expect(parsePreferencesForm(form({ quietFrom: '', quietTo: '07:00' }))).toEqual({ ok: false, code: 'VALIDATION' });
  });
});
