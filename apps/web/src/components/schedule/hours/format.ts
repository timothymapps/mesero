// Hours formatting for the hours view (T503). Pure.

/** 0 → "0 h", 90 → "1 h 30 min", 1950 → "32 h 30 min". */
export function formatHours(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
