import { esPR } from '@mesero/ui/i18n';
import { describe, expect, it } from 'vitest';
import { scheduleErrorMessage } from './errors';

describe('scheduleErrorMessage', () => {
  it('maps outages (no response or UNAVAILABLE) to the unavailable copy, never raw text', () => {
    expect(scheduleErrorMessage(null)).toBe(esPR.owner.schedule.errors.unavailable);
    expect(scheduleErrorMessage('UNAVAILABLE')).toBe(esPR.owner.schedule.errors.unavailable);
    expect(scheduleErrorMessage('FORBIDDEN_TENANT')).toBe(esPR.owner.schedule.errors.FORBIDDEN);
    expect(scheduleErrorMessage('INTERNAL')).toBe(esPR.owner.schedule.errors.generic);
  });
});
