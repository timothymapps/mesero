import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { InboxList } from 'components/notifications/InboxList';
import { MarkInboxSeen } from 'components/notifications/MarkInboxSeen';
import { PreferencesForm } from 'components/notifications/PreferencesForm';
import { PushOptIn } from 'components/notifications/PushOptIn';
import { requireUser } from 'lib/session';
import { notifications, workerContext } from '../../../../server/clients';

export const metadata = { title: esPR.notifications.title };

/** Entries per page of the list (T1822). */
const INBOX_PAGE = 20;

interface NotificationsPageProps {
  searchParams?: Promise<{ cursor?: string | string[] }>;
}

// Owners and workers both land here (sidebar "Notificaciones"): the list is the user's own, across restaurants.
export default async function NotificationsPage({ searchParams }: NotificationsPageProps = {}) {
  const user = await requireUser();
  const ctx = workerContext(user.id);
  const rawCursor = (await searchParams)?.cursor;
  const cursor = typeof rawCursor === 'string' && rawCursor.length > 0 && rawCursor.length <= 512 ? rawCursor : undefined;

  const [inboxResult, prefsResult] = await Promise.allSettled([
    notifications().myInbox(ctx, { limit: INBOX_PAGE, ...(cursor ? { cursor } : {}) }),
    notifications().myPreferences(ctx),
  ]);

  let inbox: ReactNode;
  if (inboxResult.status === 'fulfilled') {
    const page = inboxResult.value;
    const newest = page.items[0];
    inbox = (
      <>
        <InboxList
          inbox={page}
          olderHref={page.nextCursor ? `/me/notifications?cursor=${encodeURIComponent(page.nextCursor)}` : null}
          newestHref={cursor ? '/me/notifications' : null}
        />
        {/* Opening the first page reads everything up to its newest entry. */}
        {!cursor && newest && page.unreadCount > 0 ? <MarkInboxSeen upTo={newest.createdAt} /> : null}
      </>
    );
  } else {
    inbox = (
      <p role="alert" className="text-sm text-red-700">
        {esPR.notifications.inbox.unavailable}
      </p>
    );
  }

  const preferences: ReactNode =
    prefsResult.status === 'fulfilled' ? (
      <PreferencesForm initial={prefsResult.value} />
    ) : (
      <p role="alert" className="text-sm text-red-700">
        {esPR.notifications.unavailable}
      </p>
    );
  // Public by design: a VAPID public key is safe to ship to the browser (it is NEXT_PUBLIC_).
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
  return (
    <section className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.notifications.title}</h1>
        <p className="text-sm text-gray-600">{esPR.notifications.subtitle}</p>
      </header>
      {inbox}
      <PushOptIn vapidPublicKey={vapidPublicKey} />
      {preferences}
    </section>
  );
}
