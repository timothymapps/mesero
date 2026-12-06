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
  // Keyboard (T524). Help text is read through aria-describedby on the grid.
  keysHelp:
    'Teclas con un turno enfocado: flechas izquierda y derecha mueven el turno un intervalo; flechas arriba y abajo lo pasan a la fila anterior o siguiente (Turnos abiertos primero). ' +
    'Mayús más flecha izquierda o derecha ajusta el final; Alt más Mayús más flecha izquierda o derecha ajusta el inicio. ' +
    'Intro abre el turno. Suprimir o Retroceso pide confirmación para eliminarlo. Inicio y Fin van al primer y último turno de la fila.',
  // Delete confirmation (keyboard Delete never removes a shift without it).
  confirmDeleteTitle: 'Eliminar turno',
  confirmDeleteText: (what: string) => `¿Eliminar el turno ${what}?`,
  confirmDeleteYes: 'Eliminar',
  confirmDeleteNo: 'Cancelar',
  liveDeleteCancelled: 'Eliminación cancelada',
  // Live region announcements (T524). No raw error text is ever shown.
  liveMoved: (when: string, who: string) => `Turno movido a ${when}, ${who}`,
  liveResized: (range: string) => `Turno ajustado a ${range}`,
  liveCreated: (when: string) => `Turno creado, ${when}`,
  liveDeleted: 'Turno eliminado',
  liveFailed: 'No se pudo guardar el cambio',
  liveNoChange: 'No se puede mover más en esa dirección',
  // Pointer drag announcements for dnd-kit's own live region (its defaults are English).
  dragInstructions: 'Mantén pulsado y arrastra el turno para moverlo, ajustarlo o crear uno en una fila vacía.',
  dragStart: 'Turno recogido',
  dragOver: 'Turno sobre una nueva posición',
  dragEnd: 'Turno soltado',
  dragCancel: 'Movimiento cancelado',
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
  // T1604: who is available that day (from the host's availability cues).
  availability: 'Disponibles',
  timeRange: (from: string, to: string) => `${from}–${to}`,
  dayHeading: (weekday: string, day: number) => `${weekday} ${day}`,
} as const;

// Team-by-day week view (T1203). Status labels match the app's StatusPill (es-PR common.shiftStatus).
export const WEEK_STRINGS = {
  gridLabel: 'Horario semanal por empleado',
  resource: 'Empleado',
  unassigned: 'Sin asignar',
  today: 'hoy',
  weekdays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
  conflict: 'Conflicto',
  keysHelp:
    'Flechas izquierda y derecha cambian de día; arriba y abajo recorren los turnos de la celda y luego la fila anterior o siguiente. ' +
    'Inicio y Fin van al primer y último día de la fila; Control más Inicio o Fin, al principio o al final del horario. ' +
    'Intro en un turno lo abre para editarlo; Intro en el botón de agregar crea un turno para esa persona y ese día.',
  addLabel: (who: string, day: string) => `Nuevo turno: ${who}, ${day}`,
  // Gig workers booked from the marketplace (T1300): their own group, no new shifts from the grid.
  gigs: 'Gigs',
  gigLockedLabel: (who: string, day: string) => `${who}, ${day}: solo trabaja el turno de gig que aceptó`,
  cardLabel: (parts: readonly string[]) => parts.filter(Boolean).join(', '),
  status: {
    open: 'Abierto',
    confirmed: 'Confirmado',
    pending: 'Pendiente',
    cancelled: 'Cancelado',
    neutral: '',
  },
} as const;
