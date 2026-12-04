// Turns the preferences form into the body the Notifications API takes (T701). Pure.
// Both quiet-hours fields empty means no quiet hours; one empty (or malformed) is a validation error.
import { timeToMinutes } from './time';

export type PreferencesBody = {
  channels: { PUSH: boolean; SMS: boolean; EMAIL: boolean };
  quietHours: { startMinute: number; endMinute: number } | null;
};

export type ParsedPreferences = { ok: true; body: PreferencesBody } | { ok: false; code: 'VALIDATION' };

function text(fd: FormData, name: string): string {
  const v = fd.get(name);
  return typeof v === 'string' ? v.trim() : '';
}

export function parsePreferencesForm(fd: FormData): ParsedPreferences {
  const from = text(fd, 'quietFrom');
  const to = text(fd, 'quietTo');
  let quietHours: PreferencesBody['quietHours'] = null;
  if (from !== '' || to !== '') {
    const start = timeToMinutes(from);
    const end = timeToMinutes(to);
    if (start === null || end === null) return { ok: false, code: 'VALIDATION' };
    quietHours = { startMinute: start, endMinute: end };
  }
  return {
    ok: true,
    body: {
      // Unchecked boxes are absent from FormData. EMAIL has no switch: its current value travels in a hidden field.
      channels: { PUSH: fd.has('PUSH'), SMS: fd.has('SMS'), EMAIL: fd.get('EMAIL') !== 'false' },
      quietHours,
    },
  };
}
