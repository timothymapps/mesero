'use client';

// Schedule toolbar on warm cream (T1203, style guide "Calendar and staff management"): ‹ range › and "Hoy", then the
// role filter and the view toggle, then "Nuevo turno" (primary) next to the week actions (publish, copy the previous
// week), so those stay one click away. The three groups wrap as wholes (T1307).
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
  /** Last day a shift may start on (3 calendar months ahead, Puerto Rico; T1503). Next week stops past it. */
  horizonDate: string;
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
  /** "Sugerir semana" (T1602): disabled when the week has no unassigned shift. */
  suggestDisabled: boolean;
  onSuggest(): void;
}

export function ScheduleToolbar(props: ScheduleToolbarProps) {
  const { basePath, weekStart, currentWeekStart, horizonDate, roles, role, view, busy } = props;
  const roleId = useId();
  const range = formatWeekRange(weekStart);
  const weekHref = (week: string) => `${basePath}?week=${week}`;
  const navButton = 'inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-input bg-card text-ink hover:bg-accent';
  // The week after this one starts past the horizon: no link, a disabled control with the reason.
  const nextWeek = addDays(weekStart, 7);
  const nextWeekBeyondHorizon = nextWeek > horizonDate;
  // Items wrap inside a group only on phones (a group can be wider than the screen there).
  const groupClass = 'flex flex-wrap items-center gap-2 sm:flex-nowrap';

  return (
    // Three groups (T1307): date navigation, filters, week actions. Each group keeps its items on one line from the
    // sm breakpoint up and the toolbar wraps whole groups, so a narrow board never squeezes them item by item.
    <div role="group" aria-label={copy.toolbarLabel} className="flex flex-wrap items-center gap-3 rounded-panel bg-warm p-3 sm:p-4">
      <nav aria-label={copy.weekRangeLabel(range)} data-toolbar-group="nav" className={groupClass}>
        <Link href={weekHref(addDays(weekStart, -7))} className={navButton} aria-label={copy.prevWeek}>
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
        <span className="inline-flex min-h-11 items-center whitespace-nowrap rounded-control border border-input bg-card px-4 font-semibold tabular-nums text-ink">
          {range}
        </span>
        {nextWeekBeyondHorizon ? (
          <span
            aria-disabled="true"
            aria-label={copy.nextWeek}
            title={copy.horizonLimit}
            data-next-week="beyond-horizon"
            className={cn(navButton, 'cursor-not-allowed opacity-50')}
          >
            <ChevronRight className="size-5" aria-hidden />
          </span>
        ) : (
          <Link href={weekHref(nextWeek)} className={navButton} aria-label={copy.nextWeek}>
            <ChevronRight className="size-5" aria-hidden />
          </Link>
        )}
        <Link
          href={basePath}
          aria-current={weekStart === currentWeekStart ? 'date' : undefined}
          className="inline-flex min-h-11 items-center rounded-control border border-input bg-card px-4 text-sm font-semibold text-ink hover:bg-accent"
        >
          {copy.today}
        </Link>
      </nav>
      <div role="group" aria-label={copy.filtersLabel} data-toolbar-group="filters" className={groupClass}>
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
          <div role="group" aria-label={copy.viewLabel} className="inline-flex shrink-0 rounded-control border border-input bg-card p-1">
            {(['week', 'hours'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => props.onView(v)}
                className={cn(
                  'min-h-9 whitespace-nowrap rounded-[8px] px-3 text-sm font-semibold',
                  view === v ? 'bg-primary text-primary-foreground' : 'text-ink hover:bg-accent',
                )}
              >
                {v === 'week' ? copy.viewWeek : copy.viewHours}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div role="group" aria-label={copy.weekActionsLabel} data-toolbar-group="actions" className={cn(groupClass, 'sm:ml-auto')}>
        <Button
          variant="outline"
          size="sm"
          className="whitespace-nowrap"
          disabled={busy || props.suggestDisabled}
          title={props.suggestDisabled ? esPR.owner.schedule.suggestWeek.noOpenShifts : undefined}
          onClick={props.onSuggest}
        >
          {esPR.owner.schedule.suggestWeek.button}
        </Button>
        <Button variant="outline" size="sm" className="whitespace-nowrap" disabled={busy} onClick={props.onCopy}>
          {busy ? copy.copying : copy.copyPreviousWeek}
        </Button>
        <Button variant="outline" size="sm" className="whitespace-nowrap" disabled={busy} onClick={props.onPublish}>
          {busy ? copy.publishing : copy.publishWeek}
        </Button>
        <Button className="whitespace-nowrap" disabled={busy} onClick={props.onNew}>
          <Plus aria-hidden />
          {copy.newShift}
        </Button>
      </div>
    </div>
  );
}
