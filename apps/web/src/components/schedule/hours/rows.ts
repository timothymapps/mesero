// Per-staff weekly hours rows for the hours view (T503). Pure.

export interface HoursItem {
  staffId: string;
  scheduledMinutes: number;
}

export interface StaffName {
  staffId: string;
  displayName: string;
  status: string;
}

export interface HoursRow {
  staffId: string;
  name: string;
  minutes: number;
}

/**
 * One row per staff member with hours this week, plus every ACTIVE staff member at 0 h.
 * Sorted by name. A staff id missing from `staff` gets `unknownName`.
 */
export function buildHoursRows(items: readonly HoursItem[], staff: readonly StaffName[], unknownName: string): HoursRow[] {
  const minutesBy = new Map<string, number>();
  for (const item of items) {
    minutesBy.set(item.staffId, (minutesBy.get(item.staffId) ?? 0) + item.scheduledMinutes);
  }
  const names = new Map(staff.map((s) => [s.staffId, s.displayName]));
  const ids = new Set<string>([...minutesBy.keys(), ...staff.filter((s) => s.status === 'ACTIVE').map((s) => s.staffId)]);

  return [...ids]
    .map((staffId) => ({
      staffId,
      name: names.get(staffId) ?? unknownName,
      minutes: minutesBy.get(staffId) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
