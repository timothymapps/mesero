'use client';

// Shift editor dialog (T1203): the keyboard-accessible way to create a shift or change its date, times, position and
// assignee (style guide: "if the app supports moving shifts by drag, also provide a keyboard-accessible way to edit
// the date and time"). Opened from a week-view card or add button, the timeline (Enter or a drag-create) and the
// agenda. Pure form: the board runs the Server Actions and passes back an error message.
// "Sugeridos" (T1601): with `suggestions`, the editor lists the active staff ranked for the slot in the form (updated as
// the date, times or position change), each with the reasons. "Asignar" sets the person and saves through the same
// submit as the form; conflicts still only warn. Below the list, a link to Cubrir turnos for a gig.
import { POSITION_LABELS, type PositionDto, type ShiftDto, type StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import Link from 'next/link';
import { Fragment, useId, useMemo, useState, type FormEvent } from 'react';
import { Field } from 'components/common/Field';
import { pillStatusForShift, StatusPill } from 'components/common/StatusPill';
import { Button } from 'components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from 'components/ui/dialog';
import { controlClasses, Input } from 'components/ui/input';
import { canPostAsGig, isPostedGig, postAsGigHref } from '../gig/post-as-gig';
import { rangeOf, suggestStaff, type EditorValues, type SuggestionData, type SuggestionTone } from './editor';

const copy = esPR.owner.schedule;
const suggestionCopy = copy.suggestions;
const gigCopy = esPR.gigFromShift;
/** The editor shows this many suggestions at most. */
export const SUGGESTION_LIMIT = 5;
const TONE_CLASSES: Record<SuggestionTone, string> = {
  good: 'text-ink',
  warn: 'text-status-cancelled-foreground',
  info: 'text-muted-foreground',
};

export interface ShiftEditorProps {
  /** The shift being edited; absent when creating. */
  shift?: ShiftDto;
  initial: EditorValues;
  positions: readonly PositionDto[];
  /** Active staff, in display order. */
  staff: readonly StaffDto[];
  /** First and last day the date may take (the week on screen). */
  minDate: string;
  maxDate: string;
  busy: boolean;
  error: string | null;
  onSubmit(values: EditorValues, range: { start: string; end: string }): void;
  onCancelShift?(): void;
  onClose(): void;
  /** The board's week data for "Sugeridos" (T1601). Absent: no suggestions. */
  suggestions?: SuggestionData;
  /** Cubrir turnos, for a gig when nobody on the team fits. */
  gigHref?: string;
}

export function ShiftEditor({
  shift,
  initial,
  positions,
  staff,
  minDate,
  maxDate,
  busy,
  error,
  onSubmit,
  onCancelShift,
  onClose,
  suggestions,
  gigHref,
}: ShiftEditorProps) {
  const [values, setValues] = useState<EditorValues>(initial);
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const editing = shift !== undefined;
  const cancelled = shift?.status === 'CANCELLED';
  const locked = busy || cancelled;
  // A booked gig worker's shift is theirs alone (T1300): nobody is suggested for it.
  const showSuggestions = suggestions !== undefined && !cancelled && shift?.source !== 'GIG';
  const range = useMemo(() => rangeOf(values), [values]);
  const suggested = useMemo(
    () =>
      showSuggestions && suggestions
        ? suggestStaff(
            { positionId: values.positionId, range, shiftId: shift?.id, positionCode: shift?.positionCode },
            staff,
            positions,
            suggestions,
          ).slice(0, SUGGESTION_LIMIT)
        : [],
    [showSuggestions, values.positionId, range, shift?.id, shift?.positionCode, staff, positions, suggestions],
  );

  /** One click: the person goes in the form and the form is saved, as if chosen in "Empleado" and submitted. */
  const assign = (staffId: string) => {
    if (locked) return;
    const next = { ...values, resourceId: staffId };
    setValues(next);
    setInvalid(false);
    const nextRange = rangeOf(next);
    if (nextRange) onSubmit(next, nextRange);
  };
  const pill = shift ? pillStatusForShift(shift.status, shift.staffId !== null) : null;
  // "Publicar como gig" (T1505): an open schedule shift is posted as it is; once posted, Ofertas manages it.
  const postable = shift !== undefined && canPostAsGig(shift);
  const postedGig = shift !== undefined && isPostedGig(shift);
  const gigLinkHref = postable ? postAsGigHref(shift.restaurantId, shift.id) : gigHref;

  // A shift may sit on an archived position or a person who left: keep them selectable so saving does not change them.
  const positionOptions = positions.some((p) => p.id === values.positionId) || !shift
    ? positions
    : [...positions, { id: shift.positionId, restaurantId: shift.restaurantId, code: shift.positionCode, name: POSITION_LABELS[shift.positionCode], archived: true }];
  const staffOptions = staff.some((s) => s.staffId === shift?.staffId) || !shift?.staffId
    ? staff.map((s) => ({ id: s.staffId, name: s.displayName }))
    : [...staff.map((s) => ({ id: s.staffId, name: s.displayName })), { id: shift.staffId, name: shift.staffName ?? copy.unknownStaff }];

  const set = <K extends keyof EditorValues>(key: K, value: EditorValues[K]) => {
    setInvalid(false);
    setValues((v) => ({ ...v, [key]: value }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (locked) return;
    const range = rangeOf(values);
    if (!range) {
      setInvalid(true);
      return;
    }
    onSubmit(values, range);
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent aria-describedby={`${id}-help`}>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{editing ? copy.editShiftTitle : copy.newShiftTitle}</DialogTitle>
            {pill ? <StatusPill status={pill} className="self-start" /> : null}
            <DialogDescription id={`${id}-help`}>{copy.editorHelp}</DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="rounded-control border border-destructive bg-status-cancelled px-3 py-2 text-sm text-status-cancelled-foreground">
              {error}
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id={`${id}-date`} label={copy.dateLabel} className="sm:col-span-3">
              {(control) => (
                <Input {...control} type="date" required min={minDate} max={maxDate} value={values.date} disabled={locked} onChange={(e) => set('date', e.target.value)} />
              )}
            </Field>
            <Field id={`${id}-start`} label={copy.startLabel}>
              {(control) => (
                <Input {...control} type="time" required step={900} value={values.start} disabled={locked} onChange={(e) => set('start', e.target.value)} className="tabular-nums" />
              )}
            </Field>
            <Field id={`${id}-end`} label={copy.endLabel} error={invalid ? copy.invalidTimes : undefined} className="sm:col-span-2">
              {(control) => (
                <Input {...control} type="time" required step={900} value={values.end} disabled={locked} onChange={(e) => set('end', e.target.value)} className="tabular-nums" />
              )}
            </Field>
            <Field id={`${id}-position`} label={copy.positionLabel} className="sm:col-span-3">
              {(control) => (
                <select {...control} className={controlClasses} value={values.positionId} disabled={locked} onChange={(e) => set('positionId', e.target.value)}>
                  {positionOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field id={`${id}-assignee`} label={copy.assigneeLabel} className="sm:col-span-3">
              {(control) => (
                <select
                  {...control}
                  className={controlClasses}
                  value={values.resourceId ?? ''}
                  disabled={locked || postedGig}
                  onChange={(e) => set('resourceId', e.target.value === '' ? null : e.target.value)}
                >
                  <option value="">{copy.unassigned}</option>
                  {staffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {postable ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border px-3 py-2 text-sm">
              <p className="text-muted-foreground">{gigCopy.editorHelp}</p>
              <Link href={postAsGigHref(shift.restaurantId, shift.id)} className="font-medium text-ink underline">
                {gigCopy.editorButton}
              </Link>
            </div>
          ) : null}
          {postedGig ? (
            <p className="rounded-control border border-border px-3 py-2 text-sm text-muted-foreground">
              {gigCopy.postedNote}{' '}
              <Link href={`/offers/${shift.restaurantId}`} className="font-medium text-ink underline">
                {gigCopy.postedLink}
              </Link>
            </p>
          ) : null}
          {showSuggestions ? (
            <section aria-labelledby={`${id}-suggested`} className="flex flex-col gap-2 border-t border-border pt-3">
              <h3 id={`${id}-suggested`} className="text-sm font-semibold text-ink">
                {suggestionCopy.title}
              </h3>
              {range === null ? (
                <p className="text-sm text-muted-foreground">{suggestionCopy.needTimes}</p>
              ) : suggested.length === 0 ? (
                <p className="text-sm text-muted-foreground">{suggestionCopy.empty}</p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{suggestionCopy.intro}</p>
                  <ul aria-label={suggestionCopy.listLabel} className="flex flex-col divide-y divide-border">
                    {suggested.map((s) => {
                      const reasonsId = `${id}-why-${s.staffId}`;
                      const current = values.resourceId === s.staffId && shift?.staffId === s.staffId;
                      return (
                        <li key={s.staffId} className="flex items-center justify-between gap-3 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{s.name}</p>
                            <p id={reasonsId} className="text-xs">
                              {s.reasons.map((r, i) => (
                                <Fragment key={r.text}>
                                  {i > 0 ? ' · ' : null}
                                  <span className={TONE_CLASSES[r.tone]}>{r.text}</span>
                                </Fragment>
                              ))}
                            </p>
                          </div>
                          {current ? (
                            <span className="shrink-0 text-xs font-medium text-muted-foreground">{suggestionCopy.assigned}</span>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="shrink-0"
                              disabled={locked}
                              aria-label={suggestionCopy.assignTo(s.name)}
                              aria-describedby={reasonsId}
                              onClick={() => assign(s.staffId)}
                            >
                              {suggestionCopy.assign}
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {gigLinkHref ? (
                <p className="text-sm text-muted-foreground">
                  {suggestionCopy.gigPrompt}{' '}
                  <Link href={gigLinkHref} className="font-medium text-ink underline">
                    {postable ? suggestionCopy.gigLinkPost : suggestionCopy.gigLink}
                  </Link>
                </p>
              ) : null}
            </section>
          ) : null}
          <DialogFooter className="sm:justify-between">
            {editing && onCancelShift && !postedGig ? (
              <Button variant="destructive" disabled={locked} onClick={onCancelShift}>
                {copy.cancelShift}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" onClick={onClose}>
                {editing ? copy.closeDetails : copy.discardCreate}
              </Button>
              {cancelled ? null : (
                <Button type="submit" disabled={busy}>
                  {editing ? copy.saveShift : copy.createShift}
                </Button>
              )}
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
