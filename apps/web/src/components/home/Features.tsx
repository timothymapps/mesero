import Link from 'next/link';
import { esPR } from '@mesero/ui/i18n';
import { Card } from 'components/ui/card';
import { HOME_LINKS, SECTION_CLASS } from './links';

type FeatureKey = 'schedule' | 'shifts' | 'gigs' | 'availability';
const RESTAURANT_FEATURES: FeatureKey[] = ['schedule', 'shifts', 'gigs'];
const WORKER_FEATURES: FeatureKey[] = ['availability'];

function Feature({ k }: { k: FeatureKey }) {
  const f = esPR.home.features;
  return (
    <li>
      <Card className="h-full p-5">
        <h4 className="font-semibold text-ink">{f[`${k}Title`]}</h4>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{f[`${k}Body`]}</p>
      </Card>
    </li>
  );
}

/** The four existing features, grouped by audience: restaurants (schedule, open shifts, gigs) and workers. */
export function Features() {
  const t = esPR.home;
  return (
    <section id="funciones" aria-labelledby="funciones-titulo" className={`${SECTION_CLASS} bg-warm`}>
      <div className="mx-auto max-w-7xl px-6 py-16 sm:py-20 lg:px-8">
        <h2 id="funciones-titulo" className="max-w-3xl font-display text-3xl font-[650] tracking-tight text-ink sm:text-4xl">
          {t.featuresTitle}
        </h2>
        <div className="mt-10 grid gap-10 lg:grid-cols-[3fr_2fr]">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-ink">{t.forRestaurants}</h3>
            <ul className="mt-4 grid gap-4 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {RESTAURANT_FEATURES.map((k) => (
                <Feature key={k} k={k} />
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-ink">{t.forWorkers}</h3>
            <ul className="mt-4 grid gap-4">
              {WORKER_FEATURES.map((k) => (
                <Feature key={k} k={k} />
              ))}
            </ul>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">{esPR.gigs.boardDescription}</p>
            <p className="mt-3">
              <Link href={HOME_LINKS.gigs} className="font-semibold text-primary underline-offset-4 hover:underline">
                {esPR.gigs.boardTitle} <span aria-hidden="true">→</span>
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
