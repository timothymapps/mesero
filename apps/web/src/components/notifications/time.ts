// Quiet-hours helpers (T701). The API stores minutes after midnight (0–1439); the form uses HH:MM.
// Pure: safe to import from client and server code.

/** "22:30" → 1350. Empty or malformed input → null (the caller decides whether that is an error). */
export function timeToMinutes(value: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 1350 → "22:30"; null or undefined → "" (an empty time input). */
export function minutesToTime(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '';
  const h = Math.floor(minutes / 60);
  const mm = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
