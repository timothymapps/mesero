'use client';

// Shift editor dialog (T1203): the keyboard-accessible way to create a shift or change its date, times, position and
// assignee (style guide: "if the app supports moving shifts by drag, also provide a keyboard-accessible way to edit
// the date and time"). Opened from a week-view card or add button, the timeline (Enter or a drag-create) and the
// agenda. Pure form: the board runs the Server Actions and passes back an error message.
import { POSITION_LABELS, type PositionDto, type ShiftDto, type StaffDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { useId, useState, type FormEvent } from 'react';
import { Field } from 'components/common/Field';
import { pillStatusForShift, StatusPill } from 'components/common/StatusPill';
import { Button } from 'components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from 'components/ui/dialog';
import { controlClasses, Input } from 'components/ui/input';
import { rangeOf, type EditorValues } from './editor';

const copy = esPR.owner.schedule;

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
}

export function ShiftEditor({ shift, initial, positions, staff, minDate, maxDate, busy, error, onSubmit, onCancelShift, onClose }: ShiftEditorProps) {
  const [values, setValues] = useState<EditorValues>(initial);
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const editing = shift !== undefined;
  const cancelled = shift?.status === 'CANCELLED';
  const locked = busy || cancelled;
  const pill = shift ? pillStatusForShift(shift.status, shift.staffId !== null) : null;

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
                  disabled={locked}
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
          <DialogFooter className="sm:justify-between">
            {editing && onCancelShift ? (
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
