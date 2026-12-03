// es-PR strings for the scheduler widget. Components read these; no user-visible text is inline.
export const ES_PR = {
  openShifts: 'Turnos abiertos',
  resource: 'Empleado',
  noGroup: 'Sin puesto',
  weekdays: ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'],
  shiftLabel: (label: string, day: string, from: string, to: string, who: string) => `${label}, ${day} ${from}–${to}, ${who}`,
  continuesBefore: 'continúa del día anterior',
  continuesAfter: 'continúa al día siguiente',
  tones: {
    default: '',
    gig: 'gig',
    open: 'abierto',
    draft: 'borrador',
    conflict: 'conflicto',
    cancelled: 'cancelado',
  },
} as const;

export type SchedulerStrings = typeof ES_PR;
