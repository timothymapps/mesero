// "Sugerir semana" (T1602), pure: the week's unassigned shifts planned with @mesero/matching `planWeek`, from the data
// the board already holds (the same data "Sugeridos" uses). No React, no server imports. Nothing here assigns anything:
// the dialog shows the plan, and "Aplicar" saves only the rows the owner ticked, through the editor's save path.
import type { PositionDto, ShiftDto, StaffDto } from '@mesero/contracts';
import { planWeek } from '@mesero/matching';
import { positionLabel } from '../adapter';
import { localDayKey } from '../gaps/zone';
import { canPostAsGig } from '../gig/post-as-gig';
import { boardWeek, reasonText, staffCandidates, type SuggestionData, type SuggestionTone } from './editor';

/** A shift nobody on the team holds yet: no person, not a gig, still a draft or published as open. */
export function isOpenShift(s: ShiftDto): boolean {
  return s.staffId === null && s.source === 'SCHEDULE' && (s.status === 'DRAFT' || s.status === 'PUBLISHED');
}

/** The open shifts that start on one of the week's days (any horizon). The toolbar disables "Sugerir semana" without any. */
export function openWeekShifts(shifts: readonly ShiftDto[], days: readonly string[]): ShiftDto[] {
  const week = new Set(days);
  return shifts.filter((s) => isOpenShift(s) && week.has(localDayKey(s.startAt)));
}

export interface WeekSuggestionRow {
  shiftId: string;
  /** The shift's version when the plan was made: the save path checks it. */
  version: number;
  /** The suggested person (staffId). */
  staffId: string;
  name: string;
  startAt: string;
  endAt: string;
  positionName: string;
  /** es-PR reasons, in rankStaff's order. */
  reasons: { text: string; tone: SuggestionTone }[];
}

export interface WeekUnfilledShift {
  shiftId: string;
  /** The shift's restaurant: "Publicar como gig" is /offers/<restaurantId>?shift=<shiftId>. */
  restaurantId: string;
  startAt: string;
  endAt: string;
  positionName: string;
  /** canPostAsGig: an open schedule shift that has not started. Only these get the link. */
  postable: boolean;
}

export interface WeekSuggestionPlan {
  /** Ordered by start time. */
  rows: WeekSuggestionRow[];
  /** Open shifts nobody eligible can take, by start time. */
  unfilled: WeekUnfilledShift[];
  /** Open shifts that start past the 3-month horizon (T1503): not planned, counted for the dialog. */
  beyondHorizon: number;
}

export interface SuggestWeekInput {
  shifts: readonly ShiftDto[];
  staff: readonly StaffDto[];
  positions: readonly PositionDto[];
  data: SuggestionData;
  /** Monday to Sunday of the board week, 'YYYY-MM-DD'. */
  days: readonly string[];
  /** Last day a shift may start on, 'YYYY-MM-DD' (T1503). */
  horizonDate: string;
}

export function suggestWeek({ shifts, staff, positions, data, days, horizonDate }: SuggestWeekInput): WeekSuggestionPlan {
  const open = openWeekShifts(shifts, days);
  const plannable = open.filter((s) => localDayKey(s.startAt) <= horizonDate);
  const byId = new Map(open.map((s) => [s.id, s] as const));
  const names = new Map(staff.map((s) => [s.staffId, s.displayName] as const));
  const positionNames = new Map(positions.map((p) => [p.id, p.name] as const));
  const { proposals, unfilled } = planWeek({
    shifts: plannable.map((s) => ({ id: s.id, positionId: s.positionId, positionCode: s.positionCode, startAt: s.startAt, endAt: s.endAt })),
    candidates: staffCandidates(staff, data),
    week: boardWeek(data.weekStart),
  });
  const people = data.availability.people;
  const label = (shift: ShiftDto) => positionLabel(shift.positionCode, positionNames.get(shift.positionId));
  const rows = proposals.map((p): WeekSuggestionRow => {
    const shift = byId.get(p.shiftId)!;
    return {
      shiftId: shift.id,
      version: shift.version,
      staffId: p.userId,
      name: names.get(p.userId) ?? '',
      startAt: shift.startAt,
      endAt: shift.endAt,
      positionName: label(shift),
      reasons: p.reasons.flatMap((reason) => reasonText(reason, people !== null) ?? []),
    };
  });
  const unfilledShifts = unfilled.map((id) => byId.get(id)!);
  return {
    rows,
    unfilled: unfilledShifts.map((shift) => ({
      shiftId: shift.id,
      restaurantId: shift.restaurantId,
      startAt: shift.startAt,
      endAt: shift.endAt,
      positionName: label(shift),
      postable: canPostAsGig(shift),
    })),
    beyondHorizon: open.length - plannable.length,
  };
}
