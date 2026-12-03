// es-PR strings for the scheduler widget. Components read these; no user-visible text is inline.
export const ES_PR = {
  scheduleLabel: 'Horario de turnos',
  openShifts: 'Turnos abiertos',
  resource: 'Empleado',
  noGroup: 'Sin puesto',
  weekdays: ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'],
  shiftLabel: (label: string, day: string, from: string, to: string, who: string) => `${label}, ${day} ${from}–${to}, ${who}`,
  conflictReason: (reason: string) => `motivo: ${reason}`,
  readOnly: 'solo lectura',
  newShift: 'Nuevo turno',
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

// Agenda view (below 768 px). Kept apart from ES_PR so the grid's dictionary is unchanged.
export const AGENDA_STRINGS = {
  noShifts: 'Sin turnos',
  timeRange: (from: string, to: string) => `${from}–${to}`,
  dayHeading: (weekday: string, day: number) => `${weekday} ${day}`,
} as const;
