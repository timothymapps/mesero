import { POSITION_LABELS, townName } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { StatusPill } from 'components/common/StatusPill';
import { formatMoney } from 'components/gigs/format';
import { TipBadge } from 'components/gigs/TipBadge';
import { Card } from 'components/ui/card';
import { sampleDays, sampleGig, sampleWeek } from './sampleData';

// "Vista de ejemplo" panels (T1201): a small weekly schedule and the open shift a worker sees. Static, fictitious
// data (sampleData.ts), the app's own labels and pills; nothing here is a link or a control.

/** The "Vista de ejemplo" tag that sits above every sample panel. */
export function SampleTag({ className = '' }: { className?: string }) {
  return (
    <p className={`inline-flex items-center rounded-full border border-ink/20 bg-card px-3 py-1 text-xs font-semibold uppercase tracking-wider text-ink ${className}`}>
      {esPR.home.sample.label}
    </p>
  );
}

export function SampleSchedule() {
  const s = esPR.owner.schedule;
  return (
    <Card className="overflow-hidden">
      <p className="border-b border-border bg-muted px-4 py-3 text-sm font-semibold text-ink">{s.boardTitle}</p>
      <table className="w-full table-fixed border-collapse text-left text-xs">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="w-[22%] px-2 py-2 font-semibold sm:w-[28%] sm:px-3">
              {s.staffColumn}
            </th>
            {sampleDays.map((day) => (
              <th key={day} scope="col" className="border-l border-border px-1.5 py-2 font-semibold sm:px-2">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sampleWeek.map((row) => (
            <tr key={row.name ?? 'open'} className="border-t border-border align-top">
              <th scope="row" className="break-words px-2 py-2 font-normal sm:px-3">
                <span className="block font-semibold text-ink">{row.name ?? esPR.home.sample.unassigned}</span>
                {row.position ? <span className="hidden text-muted-foreground sm:block">{POSITION_LABELS[row.position]}</span> : null}
              </th>
              {row.shifts.map((shift, i) => (
                <td key={sampleDays[i]} className="border-l border-border px-1.5 py-2 sm:px-2">
                  {shift ? (
                    <span className="flex flex-col items-start gap-1">
                      <time className="font-medium text-ink">{shift.time}</time>
                      <StatusPill status={shift.status} className="px-1.5 text-[0.625rem] sm:px-2 sm:text-[0.6875rem]" />
                    </span>
                  ) : (
                    <span className="text-muted-foreground" aria-hidden="true">
                      –
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        </table>
    </Card>
  );
}

export function SampleGigCard() {
  const g = esPR.gigs;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-ink">{POSITION_LABELS[sampleGig.position]}</p>
          <p className="text-sm text-muted-foreground">
            {esPR.home.sample.restaurant} · {townName(sampleGig.townCode)}
          </p>
        </div>
        <StatusPill status="open" />
      </div>
      <p className="text-sm text-ink">{sampleGig.window}</p>
      <p className="text-sm text-ink">
        <span className="font-semibold">{`${formatMoney(sampleGig.hourlyRateCents)}${g.perHour}`}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <TipBadge policy={sampleGig.tipPolicy} />
      </div>
      <p className="text-sm text-muted-foreground">{g.tipsOutsideApp}</p>
    </Card>
  );
}
