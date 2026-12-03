import { esPR } from '@mesero/ui/i18n';
import { FeedPanel } from 'components/me/FeedPanel';
import { IcsUploadForm } from 'components/me/IcsUploadForm';
import { requireUser } from 'lib/session';

export const metadata = { title: esPR.me.calendar.title };

export default async function MyCalendarPage() {
  await requireUser();
  return (
    <section className="flex flex-col gap-10">
      <IcsUploadForm />
      <FeedPanel />
    </section>
  );
}
