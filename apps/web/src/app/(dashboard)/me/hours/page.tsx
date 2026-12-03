import type { ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { HoursSummary } from 'components/me/HoursSummary';
import { todayInPr, weekStartMonday } from 'components/me/time';
import { requireUser } from 'lib/session';
import { calendar, workerContext } from 'server/clients';

export const metadata = { title: esPR.me.hours.title };

export default async function MyHoursPage() {
  const user = await requireUser();
  const weekStart = weekStartMonday(todayInPr());
  let content: ReactNode;
  try {
    const hours = await calendar().myHours(workerContext(user.id), weekStart);
    content = <HoursSummary weekStart={hours.weekStart} scheduledMinutes={hours.scheduledMinutes} />;
  } catch {
    content = <p role="alert" className="text-sm text-red-700">{esPR.me.errors.UNAVAILABLE}</p>;
  }
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.me.hours.title}</h1>
        <p className="text-sm text-gray-600">{esPR.me.hours.subtitle}</p>
      </header>
      {content}
    </section>
  );
}
