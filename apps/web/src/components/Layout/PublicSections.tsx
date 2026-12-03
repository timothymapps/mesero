import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';

// Presentational sections for the public pages. They live under components/
// so Tailwind's content globs (src/pages, src/components) generate their classes.

const featureKeys = ['schedule', 'shifts', 'gigs', 'availability'] as const;
const tipKeys = ['pozoComun', 'individuales', 'sinPropinas'] as const;

export function HomeSections() {
  const t = esPR.home;
  return (
    <>
      <section className="mx-auto max-w-7xl px-6 py-16 sm:py-24 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-semibold text-indigo-600">{t.eyebrow}</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight text-gray-900 sm:text-5xl">
            {t.title}
          </h1>
          <p className="mt-6 text-lg leading-8 text-gray-600">{t.subtitle}</p>
          <div className="mt-8 flex items-center justify-center gap-x-6">
            <Link
              href="/login"
              className="rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
            >
              {t.ctaPrimary}
            </Link>
            <Link
              href="/about"
              className="text-sm font-semibold leading-6 text-gray-900 hover:text-indigo-600"
            >
              {t.ctaSecondary} <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="bg-gray-50 px-6 py-16 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 className="text-2xl font-bold tracking-tight text-gray-900">{t.featuresTitle}</h2>
          <div className="mt-10 grid gap-8 sm:grid-cols-2">
            {featureKeys.map((key) => (
              <div key={key} className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-gray-200">
                <h3 className="text-base font-semibold text-gray-900">
                  {t.features[`${key}Title` as const]}
                </h3>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                  {t.features[`${key}Body` as const]}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-16 lg:px-8">
        <h2 className="text-2xl font-bold tracking-tight text-gray-900">{t.tipsTitle}</h2>
        <p className="mt-3 max-w-3xl text-gray-600">{t.tipsBody}</p>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {tipKeys.map((key) => (
            <div key={key} className="rounded-xl border border-gray-200 p-6">
              <h3 className="font-semibold text-gray-900">{t.tipPolicies[key].name}</h3>
              <p className="mt-2 text-sm leading-6 text-gray-600">{t.tipPolicies[key].body}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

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
