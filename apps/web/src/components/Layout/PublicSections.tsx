import { esPR } from '@mesero/ui/i18n';

// Presentational sections for the about page (the homepage has its own, in components/home). They live under
// components/ so Tailwind's content globs generate their classes.

export function AboutSections() {
  const t = esPR.about;
  return (
    <>
      <section className="mx-auto max-w-3xl px-6 py-16 sm:py-24">
        <h1 className="text-4xl font-bold tracking-tight text-gray-900">{t.title}</h1>
        <p className="mt-4 text-lg text-gray-600">{t.subtitle}</p>
      </section>

      <section className="mx-auto max-w-3xl px-6 pb-16">
        <h2 className="text-2xl font-bold tracking-tight text-gray-900">{t.missionTitle}</h2>
        <p className="mt-4 leading-7 text-gray-700">{t.missionBody}</p>
      </section>

      <section className="bg-gray-50 px-6 py-16">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-2xl font-bold tracking-tight text-gray-900">{t.howTitle}</h2>
          <ol className="mt-8 list-decimal space-y-4 pl-6 leading-7 text-gray-700">
            <li>{t.steps.one}</li>
            <li>{t.steps.two}</li>
            <li>{t.steps.three}</li>
          </ol>
        </div>
      </section>
    </>
  );
}
