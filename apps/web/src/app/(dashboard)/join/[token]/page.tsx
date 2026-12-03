import { esPR } from '@mesero/ui/i18n';
import { JoinForm } from 'components/team/JoinForm';

export const metadata = { title: esPR.team.join.title };

type JoinTokenPageProps = { params: Promise<{ token: string }> };

/** The token is passed straight to the action on click; no invite lookup happens on this page. */
export default async function JoinTokenPage({ params }: JoinTokenPageProps) {
  const { token } = await params;
  return (
    <section className="flex max-w-xl flex-col gap-6">
      <h1 className="text-xl font-semibold text-gray-900">{esPR.team.join.title}</h1>
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <JoinForm token={token} />
      </div>
    </section>
  );
}
