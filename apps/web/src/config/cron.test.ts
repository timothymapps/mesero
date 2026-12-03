import { describe, expect, it } from 'vitest';
import { crons, drainSchedule } from './cron';

describe('drain schedule switch', () => {
  it.each([[undefined], [''], ['daily'], [' DAILY ']])('%s → daily (Hobby-safe)', (v) => {
    expect(drainSchedule(v)).toBe('7 5 * * *');
  });
  it('minute → every minute (Pro)', () => {
    expect(drainSchedule('minute')).toBe('* * * * *');
  });
  it('rejects anything else so a typo fails the build', () => {
    expect(() => drainSchedule('hourly')).toThrow(/OUTBOX_DRAIN_SCHEDULE/);
  });
  it('both crons are always present', () => {
    expect(crons({}).map((c) => c.path)).toEqual(['/api/internal/invites/purge', '/api/internal/outbox/drain']);
  });
});
