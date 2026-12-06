'use client';

// "Sugerir semana" preview (T1602): one row per proposed shift (day, time, position → person, with the reasons) and the
// shifts nobody fits, each with "Publicar como gig" for that shift (T1505). Every row starts ticked; "Aplicar" hands only the ticked rows to the
// board, which saves them through the editor's save path (they stay drafts). Nothing is assigned from this dialog alone.
import { formatShortRange } from '@mesero/scheduler-ui';
import { esPR } from '@mesero/ui/i18n';
import Link from 'next/link';
import { useId, useState } from 'react';
import { Button } from 'components/ui/button';
import { Checkbox } from 'components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from 'components/ui/dialog';
import { formatDayLabel, localDayKey, RESTAURANT_TZ } from '../gaps/zone';
import { postAsGigHref } from '../gig/post-as-gig';
import type { WeekSuggestionRow, WeekUnfilledShift } from './week-suggestions';

const copy = esPR.owner.schedule.suggestWeek;

export interface SuggestWeekDialogProps {
  rows: readonly WeekSuggestionRow[];
  unfilled: readonly WeekUnfilledShift[];
  beyondHorizon: number;
  busy: boolean;
  /** Called with the ticked rows only. */
  onApply(rows: WeekSuggestionRow[]): void;
  onClose(): void;
}

/** "martes, 8 de diciembre · 10:00 a. m.–6:00 p. m. · Mesero/a" */
function shiftLabel(startAt: string, endAt: string, positionName: string): string {
  return `${formatDayLabel(localDayKey(startAt))} · ${formatShortRange(startAt, endAt, RESTAURANT_TZ)} · ${positionName}`;
}

export function SuggestWeekDialog({ rows, unfilled, beyondHorizon, busy, onApply, onClose }: SuggestWeekDialogProps) {
  const id = useId();
  // Every proposal starts ticked; the owner unticks what they do not want.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(rows.map((r) => r.shiftId)));
  const toggle = (shiftId: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(shiftId);
      else next.delete(shiftId);
      return next;
    });
  const chosen = rows.filter((r) => ticked.has(r.shiftId));

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent aria-describedby={`${id}-intro`} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription id={`${id}-intro`}>{copy.intro}</DialogDescription>
        </DialogHeader>

        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.none}</p>
        ) : (
          <ul aria-label={copy.rowsLabel} className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {rows.map((row) => {
              const checkId = `${id}-row-${row.shiftId}`;
              const reasonsId = `${checkId}-reasons`;
              const label = shiftLabel(row.startAt, row.endAt, row.positionName);
              return (
                <li key={row.shiftId} className="flex items-start gap-3 rounded-control border border-border px-3 py-2 text-sm" data-suggestion={row.shiftId}>
                  <Checkbox
                    id={checkId}
                    className="mt-0.5"
                    checked={ticked.has(row.shiftId)}
                    disabled={busy}
                    aria-describedby={reasonsId}
                    onCheckedChange={(state) => toggle(row.shiftId, state === true)}
                  />
                  <div className="min-w-0 flex-1">
                    <label htmlFor={checkId} className="block font-medium text-ink">
                      {label} → <span className="font-semibold">{row.name}</span>
                    </label>
                    <ul id={reasonsId} className="mt-1 flex flex-wrap gap-1.5">
                      {row.reasons.map((reason) => (
                        <li
                          key={reason.text}
                          className={`rounded-full border border-border px-2 py-0.5 text-xs ${reason.tone === 'warn' ? 'text-status-cancelled-foreground' : 'text-muted-foreground'}`}
                        >
                          {reason.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {unfilled.length > 0 ? (
          <section aria-labelledby={`${id}-unfilled`} className="flex flex-col gap-2 rounded-control border border-dashed border-border px-3 py-3 text-sm">
            <h3 id={`${id}-unfilled`} className="font-semibold text-ink">
              {copy.unfilledTitle}
            </h3>
            <ul className="flex flex-col gap-1">
              {unfilled.map((shift) => (
                <li key={shift.shiftId} className="flex flex-wrap items-center justify-between gap-2 tabular-nums" data-unfilled={shift.shiftId}>
                  <span>{shiftLabel(shift.startAt, shift.endAt, shift.positionName)}</span>
                  {shift.postable ? (
                    <Link href={postAsGigHref(shift.restaurantId, shift.shiftId)} className="font-semibold text-ink underline">
                      {copy.postGig}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {beyondHorizon > 0 ? <p className="text-sm text-muted-foreground">{copy.beyondHorizon(beyondHorizon)}</p> : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {copy.back}
          </Button>
          <Button disabled={busy || chosen.length === 0} onClick={() => onApply(chosen)}>
            {copy.apply(chosen.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
