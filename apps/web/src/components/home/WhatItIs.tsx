import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { COMPANY_INFO } from 'constants/companyInfo';
import { TileField } from './Ornaments';
import { SampleGigCard, SampleSchedule, SampleTag } from './SamplePanels';
import { HOME_LINKS, SECTION_CLASS } from './links';

export function WhatItIs() {
  const t = esPR.home;
  return (
    <section id="que-es" aria-labelledby="que-es-titulo" className={`${SECTION_CLASS} overflow-x-clip bg-surface`}>
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-6 py-16 sm:py-20 lg:grid-cols-2 lg:px-8">
        <div>
          <h2 id="que-es-titulo" className="font-display text-3xl font-[650] tracking-tight text-ink sm:text-4xl">
            {t.whatTitle.replace('{name}', COMPANY_INFO.name)}
          </h2>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">{COMPANY_INFO.description}</p>
          <p className="mt-6">
            <Link href={HOME_LINKS.about} className="font-semibold text-primary underline-offset-4 hover:underline">
              {t.ctaSecondary} <span aria-hidden="true">→</span>
            </Link>
          </p>
        </div>

        <figure>
          <figcaption className="mb-4 flex flex-col items-start gap-1">
            <SampleTag />
            <span className="text-xs text-muted-foreground">{t.sample.note}</span>
          </figcaption>
          <div className="relative isolate grid gap-4">
            {/* Ornamental tiles behind the panels (≤ 16 px drift, home.css); the panels themselves never move. */}
            <div aria-hidden="true" className="pointer-events-none absolute -inset-x-4 -bottom-4 top-8 -z-10 overflow-clip rounded-panel sm:-inset-x-6 sm:-bottom-6">
              <div data-parallax="tile" className="home-drift-tile absolute inset-x-0 -bottom-6 top-0 opacity-[0.15]">
                <TileField />
              </div>
            </div>
            <SampleSchedule />
            <div className="sm:ml-16">
              <SampleGigCard />
            </div>
          </div>
        </figure>
      </div>
    </section>
  );
}
