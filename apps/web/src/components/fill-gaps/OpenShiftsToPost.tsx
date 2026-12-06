// Cubrir turnos (T1505): the restaurant's open schedule shifts that are not posted yet, each with "Publicar como gig".
// Once posted, the shift is a posting like any other and the FILL_GAPS ranking above lists people for it.
import Link from 'next/link';
import { POSITION_LABELS, type ShiftDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { formatWindow } from 'components/gigs/format';
import { postAsGigHref } from 'components/schedule/gig/post-as-gig';

const T = esPR.gigFromShift;

export function OpenShiftsToPost({ restaurantId, shifts }: { restaurantId: string; shifts: readonly ShiftDto[] }) {
  return (
    <section aria-labelledby="open-shifts-title" className="flex flex-col gap-2">
      <h2 id="open-shifts-title" className="text-base font-semibold text-gray-900">
        {T.openShiftsTitle}
      </h2>
      <p className="text-sm text-gray-600">{shifts.length === 0 ? T.openShiftsEmpty : T.openShiftsHelp}</p>
      {shifts.length > 0 ? (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {shifts.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 rounded-lg border border-gray-200 bg-white p-3 text-sm">
              <span className="font-semibold text-gray-900">{POSITION_LABELS[s.positionCode]}</span>
              <span className="text-gray-800">{formatWindow(s.startAt, s.endAt)}</span>
              <Link href={postAsGigHref(restaurantId, s.id)} className="font-medium text-gray-900 underline">
                {T.editorButton}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
