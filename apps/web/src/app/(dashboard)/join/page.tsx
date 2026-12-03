import { esPR } from '@mesero/ui/i18n';
import { JoinForm } from 'components/team/JoinForm';

export const metadata = { title: esPR.team.join.formTitle };

export default function JoinByKeyPage() {
  return (
    <section className="flex max-w-xl flex-col gap-6">
      <h1 className="text-xl font-semibold text-gray-900">{esPR.team.join.formTitle}</h1>
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <JoinForm />
      </div>
    </section>
  );
}
