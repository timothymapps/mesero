// The caller's past notifications on /me/notifications (T1822): newest first, one per event, each linking to its
// app path. "Nuevo" marks entries newer than the last visit. Only same-origin paths become links (inbox.ts).
import Link from 'next/link';
import type { NotificationInboxDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { formatPrDateTime } from 'components/me/time';
import { inboxHref } from './inbox';

const T = esPR.notifications.inbox;

export function InboxList({
  inbox,
  olderHref,
  newestHref,
}: {
  inbox: NotificationInboxDto;
  /** Link to the next (older) page, when there is one. */
  olderHref: string | null;
  /** Link back to the first page, shown on later pages. */
  newestHref: string | null;
}) {
  return (
    <section aria-labelledby="inbox-heading" className="flex flex-col gap-3">
      <h2 id="inbox-heading" className="text-base font-semibold text-gray-900">
        {T.heading}
      </h2>
      {inbox.items.length === 0 ? (
        <p className="text-sm text-gray-600">{T.empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-200 rounded-md border border-gray-200 bg-white">
          {inbox.items.map((item) => {
            const href = inboxHref(item.url);
            const title = <span className="font-semibold text-gray-900">{item.title}</span>;
            return (
              <li key={item.id} data-unread={item.unread ? 'true' : undefined} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  {item.unread ? (
                    <span className="rounded-full bg-flag px-2 py-0.5 text-xs font-semibold text-white">{T.unread}</span>
                  ) : null}
                  {href ? (
                    <Link href={href} className="hover:underline">
                      {title}
                    </Link>
                  ) : (
                    title
                  )}
                </div>
                <p className="text-sm text-gray-700">{item.body}</p>
                <time dateTime={item.createdAt} className="text-xs text-gray-500">
                  {formatPrDateTime(item.createdAt)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
      {olderHref || newestHref ? (
        <div className="flex flex-wrap gap-4 text-sm font-semibold">
          {newestHref ? (
            <Link href={newestHref} className="text-flag hover:underline">
              {T.newest}
            </Link>
          ) : null}
          {olderHref ? (
            <Link href={olderHref} className="text-flag hover:underline">
              {T.older}
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
