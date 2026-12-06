// T1504: one set of position names. POSITION_LABELS is the source for the schedule, the gaps list, Mis turnos,
// the positions screen and the gig screens; this pins the three names the owner sees most.
import { describe, expect, it } from 'vitest';
import { POSITION_LABELS } from './labels';

describe('POSITION_LABELS', () => {
  it('names the roles the way the schedule and the positions screen do', () => {
    expect(POSITION_LABELS.SERVER).toBe('Mesero/a');
    expect(POSITION_LABELS.BUSSER).toBe('Ayudante de mesa');
    expect(POSITION_LABELS.HOST).toBe('Anfitrión/a');
  });
});
