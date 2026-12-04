import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { PreferencesForm } from 'components/notifications/PreferencesForm';
import { PushOptIn } from 'components/notifications/PushOptIn';
import { requireUser } from 'lib/session';
import { notifications, workerContext } from '../../../../server/clients';

export const metadata = { title: esPR.notifications.title };

export default async function NotificationsPage() {
  const user = await requireUser();
  let preferences: ReactNode;
  try {
    const prefs = await notifications().myPreferences(workerContext(user.id));
    preferences = <PreferencesForm initial={prefs} />;
  } catch {
    preferences = (
      <p role="alert" className="text-sm text-red-700">
        {esPR.notifications.unavailable}
      </p>
    );
  }
  // Public by design: a VAPID public key is safe to ship to the browser (it is NEXT_PUBLIC_).
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
  return (
    <section className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.notifications.title}</h1>
        <p className="text-sm text-gray-600">{esPR.notifications.subtitle}</p>
      </header>
      <PushOptIn vapidPublicKey={vapidPublicKey} />
      {preferences}
    </section>
  );
}
