// Pure logic of the shift editor (T1203): form values from a shift, suggested times for a new one, and the form back
// to an instant range in the restaurant zone. Since T1601 also the suggested people ("Sugeridos") for the slot in the
// form, ranked by @mesero/matching `rankStaff` from what the board already loaded. No React, no server imports.
import type { PositionCode, PositionDto, ShiftDto, StaffDto, WorkerSchedulePrefsDto } from '@mesero/contracts';
import { rankStaff, type StaffCandidate, type StaffReason } from '@mesero/matching';
import { esPR } from '@mesero/ui/i18n';
import type { BoardAvailability } from '../adapter';
import { addDays, localClock, localDayKey, weekBounds, zonedIso } from '../gaps/zone';
import { formatHours } from '../hours/format';

export interface EditorValues {
  /** Restaurant-local day 'YYYY-MM-DD'. */
  date: string;
  /** 'HH:mm' local. An end at or before the start means the next day. */
  start: string;
  end: string;
  positionId: string;
  /** null = "Sin asignar" (open shift). */
  resourceId: string | null;
}

export const DEFAULT_TIMES = { start: '16:00', end: '22:00' } as const;
const DAY_MS = 86_400_000;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function valuesFromShift(s: ShiftDto): EditorValues {
  return {
    date: localDayKey(s.startAt),
    start: localClock(s.startAt),
    end: localClock(s.endAt),
    positionId: s.positionId,
    resourceId: s.staffId,
  };
}

/**
 * Times for a new shift: the start/end pair this person works most often in the loaded shifts, else the most common
 * pair of the week, else 4–10 p. m. Cancelled shifts are ignored; ties go to the earliest pair.
 */
export function suggestTimes(shifts: readonly ShiftDto[], resourceId: string | null): { start: string; end: string } {
  const live = shifts.filter((s) => s.status !== 'CANCELLED');
  const mostCommon = (list: readonly ShiftDto[]) => {
    const counts = new Map<string, number>();
    for (const s of list) {
      const key = `${localClock(s.startAt)}-${localClock(s.endAt)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const best = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (!best) return null;
    const [start, end] = best[0].split('-') as [string, string];
    return { start, end };
  };
  return (
    (resourceId !== null ? mostCommon(live.filter((s) => s.staffId === resourceId)) : null) ??
    mostCommon(live) ?? { ...DEFAULT_TIMES }
  );
}

/** The form as ISO instants, or null when a field is malformed. End ≤ start rolls to the next day (overnight). */
export function rangeOf(v: Pick<EditorValues, 'date' | 'start' | 'end'>): { start: string; end: string } | null {
  if (!DATE.test(v.date) || !CLOCK.test(v.start) || !CLOCK.test(v.end)) return null;
  const start = zonedIso(v.date, v.start);
  const endDay = v.end <= v.start ? addDays(v.date, 1) : v.date;
  const end = zonedIso(endDay, v.end);
  const length = Date.parse(end) - Date.parse(start);
  if (!(length > 0) || length > DAY_MS) return null;
  return { start, end };
}

// ---------------------------------------------------------------------------------------------------------------
// Suggested people (T1601)
// ---------------------------------------------------------------------------------------------------------------

/** What the suggestions use from a staff member's worker profile (server/schedule/staff-profiles). */
export interface StaffProfile {
  positions: readonly PositionCode[];
  /** null for a Marketplace that predates T1601. */
  schedule: WorkerSchedulePrefsDto | null;
}

/** Everything the board already holds for its week; the editor never fetches. */
export interface SuggestionData {
  shifts: readonly ShiftDto[];
  availability: BoardAvailability;
  /** Keyed by staffId; people without a worker profile are absent. */
  profiles: Readonly<Record<string, StaffProfile>>;
  /** Monday of the board week, 'YYYY-MM-DD'. */
  weekStart: string;
}

export type SuggestionTone = 'good' | 'warn' | 'info';

export interface Suggestion {
  staffId: string;
  name: string;
  /** es-PR text, in rankStaff's reason order. */
  reasons: { text: string; tone: SuggestionTone }[];
}

const suggestionCopy = esPR.owner.schedule.suggestions;

/**
 * The es-PR text of one rankStaff reason. `availabilityKnown: false` (Calendar could not be read) drops "Sin
 * disponibilidad compartida", which would not be true.
 */
export function reasonText(reason: StaffReason, availabilityKnown = true): { text: string; tone: SuggestionTone } | null {
  switch (reason.kind) {
    case 'available':
      return { text: suggestionCopy.available, tone: 'good' };
    case 'not_shared':
      return availabilityKnown ? { text: suggestionCopy.notShared, tone: 'info' } : null;
    case 'outside_availability':
      return { text: suggestionCopy.outside, tone: 'warn' };
    case 'hours_this_week':
      return {
        text: reason.minutes === 0 ? suggestionCopy.noHoursThisWeek : suggestionCopy.hoursThisWeek(formatHours(reason.minutes)),
        tone: 'info',
      };
    case 'over_weekly_max':
      return { text: suggestionCopy.overWeeklyMax(formatHours(reason.maxHours * 60)), tone: 'warn' };
    case 'preferred_schedule':
      return { text: suggestionCopy.preferred, tone: 'good' };
    case 'outside_preferred_schedule':
      return { text: suggestionCopy.outsidePreferred, tone: 'warn' };
    case 'short_rest':
      return { text: suggestionCopy.shortRest(formatHours(reason.minutes)), tone: 'warn' };
  }
}

/** The week's bounds as the matching engine takes them: [Monday 00:00, next Monday 00:00) in the restaurant zone. */
export function boardWeek(weekStart: string): { startAt: string; endAt: string } {
  const { from, to } = weekBounds(weekStart);
  return { startAt: from, endAt: to };
}

/**
 * What rankStaff takes for each active staff member, from the board's data only: this restaurant's live shifts (minus
 * `excludeShiftId`, the shift being edited), the availability shared with it, its approved days off, anonymous busy
 * time and the worker profile. Shared by "Sugeridos" (one slot) and "Sugerir semana" (the whole week).
 */
export function staffCandidates(
  staff: readonly StaffDto[],
  data: SuggestionData,
  excludeShiftId?: string,
): (StaffCandidate & { name: string })[] {
  const live = data.shifts.filter((s) => s.status !== 'CANCELLED' && s.id !== excludeShiftId);
  const people = data.availability.people;
  return staff
    .filter((s) => s.status === 'ACTIVE')
    .map((s): StaffCandidate & { name: string } => {
      const own = live.filter((x) => x.staffId === s.staffId);
      const person = people?.[s.staffId];
      const profile = data.profiles[s.staffId];
      return {
        id: s.staffId,
        name: s.displayName,
        positionIds: [...new Set(own.map((x) => x.positionId))],
        positionCodes: profile?.positions ?? [],
        shifts: own.map((x) => ({ startAt: x.startAt, endAt: x.endAt })),
        timeOff: data.availability.timeOff.filter((t) => t.staffId === s.staffId),
        availability: person?.shared ? person.windows : null,
        busy: person?.busy ?? [],
        prefs: profile?.schedule ?? null,
      };
    });
}

/**
 * Active staff ranked for the slot in the form (rankStaff): people without the position, on an approved day off or
 * busy at that time are left out. `shiftId` is the shift being edited: it is not counted against anyone. Only this
 * restaurant's shifts, the availability shared with it and anonymous busy time are used, so no reason can name or
 * time another restaurant. Returns [] when the form has no valid range or no position.
 */
export function suggestStaff(
  slot: { positionId: string; range: { start: string; end: string } | null; shiftId?: string; positionCode?: PositionCode },
  staff: readonly StaffDto[],
  positions: readonly PositionDto[],
  data: SuggestionData,
): Suggestion[] {
  const positionCode = positions.find((p) => p.id === slot.positionId)?.code ?? slot.positionCode;
  if (!slot.range || !slot.positionId || !positionCode) return [];
  const people = data.availability.people;
  const { ranked } = rankStaff(
    {
      positionId: slot.positionId,
      positionCode,
      startAt: slot.range.start,
      endAt: slot.range.end,
      week: boardWeek(data.weekStart),
    },
    staffCandidates(staff, data, slot.shiftId),
  );
  return ranked.map((r) => ({
    staffId: r.candidate.id,
    name: r.candidate.name,
    reasons: r.reasons.flatMap((reason) => reasonText(reason, people !== null) ?? []),
  }));
}
