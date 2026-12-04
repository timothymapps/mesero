'use client';

// Schedule toolbar on warm cream (T1203, style guide "Calendar and staff management"): ‹ range › and "Hoy" grouped
// on one side with the role filter and the view toggle; "Nuevo turno" (primary) on the other, next to the week
// actions (publish, copy the previous week), so those stay one click away.
import { esPR } from '@mesero/ui/i18n';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { cn } from 'lib/utils';
import { addDays, formatWeekRange } from '../gaps/zone';

const copy = esPR.owner.schedule;

export type ScheduleView = 'week' | 'hours';

export interface ScheduleToolbarProps {
  /** Path of the board without the query string. */
  basePath: string;
  weekStart: string;
  currentWeekStart: string;
  roles: readonly string[];
  role: string | null;
  onRole(role: string | null): void;
  view: ScheduleView;
  onView(view: ScheduleView): void;
  /** False on narrow screens, where the agenda replaces both views. */
  showViewToggle: boolean;
  busy: boolean;
  onNew(): void;
  onPublish(): void;
  onCopy(): void;
}

export function ScheduleToolbar(props: ScheduleToolbarProps) {
  const { basePath, weekStart, currentWeekStart, roles, role, view, busy } = props;
  const roleId = useId();
  const range = formatWeekRange(weekStart);
  const weekHref = (week: string) => `${basePath}?week=${week}`;
  const navButton = 'inline-flex size-11 items-center justify-center rounded-control border border-input bg-card text-ink hover:bg-accent';

  return (
    <div role="group" aria-label={copy.toolbarLabel} className="flex flex-col gap-3 rounded-panel bg-warm p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={copy.weekRangeLabel(range)} className="flex flex-wrap items-center gap-2">
          <Link href={weekHref(addDays(weekStart, -7))} className={navButton} aria-label={copy.prevWeek}>
            <ChevronLeft className="size-5" aria-hidden />
          </Link>
          <span className="inline-flex min-h-11 items-center rounded-control border border-input bg-card px-4 font-semibold tabular-nums text-ink">
            {range}
          </span>
          <Link href={weekHref(addDays(weekStart, 7))} className={navButton} aria-label={copy.nextWeek}>
            <ChevronRight className="size-5" aria-hidden />
          </Link>
          <Link
            href={basePath}
            aria-current={weekStart === currentWeekStart ? 'date' : undefined}
            className="inline-flex min-h-11 items-center rounded-control border border-input bg-card px-4 text-sm font-semibold text-ink hover:bg-accent"
          >
            {copy.today}
          </Link>
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={props.onCopy}>
            {busy ? copy.copying : copy.copyPreviousWeek}
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={props.onPublish}>
            {busy ? copy.publishing : copy.publishWeek}
          </Button>
          <Button disabled={busy} onClick={props.onNew}>
            <Plus aria-hidden />
            {copy.newShift}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={roleId} className="sr-only">
          {copy.roleFilterLabel}
        </label>
        <select
          id={roleId}
          className={cn(controlClasses, 'min-h-11 w-auto min-w-52')}
          value={role ?? ''}
          onChange={(e) => props.onRole(e.target.value === '' ? null : e.target.value)}
        >
          <option value="">{copy.allRoles}</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        {props.showViewToggle ? (
          <div role="group" aria-label={copy.viewLabel} className="inline-flex rounded-control border border-input bg-card p-1">
            {(['week', 'hours'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => props.onView(v)}
                className={cn(
                  'min-h-9 rounded-[8px] px-3 text-sm font-semibold',
                  view === v ? 'bg-primary text-primary-foreground' : 'text-ink hover:bg-accent',
                )}
              >
                {v === 'week' ? copy.viewWeek : copy.viewHours}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
