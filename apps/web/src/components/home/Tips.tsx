import { POSITION_LABELS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { formatMoney } from 'components/gigs/format';
import { TipBadge } from 'components/gigs/TipBadge';
import { SampleTag } from './SamplePanels';
import { sampleGig } from './sampleData';
import { SECTION_CLASS } from './links';

const POLICIES = ['pozoComun', 'individuales', 'sinPropinas'] as const;

/** Navy band: the three tip policies, one sample shift summary, and the rule that tips stay outside the app. */
export function Tips() {
  const t = esPR.home;
  const g = esPR.gigs;
  return (
    <section id="propinas" aria-labelledby="propinas-titulo" className={`${SECTION_CLASS} bg-ink text-canvas`}>
      <div className="mx-auto max-w-7xl px-6 py-16 sm:py-20 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[3fr_2fr] lg:items-end">
          <div>
            <h2 id="propinas-titulo" className="font-display text-3xl font-[650] tracking-tight sm:text-4xl">
              {t.tipsTitle}
            </h2>
            <p className="mt-4 max-w-2xl text-lg leading-8 text-canvas/85">{t.tipsBody}</p>
          </div>
          {/* Illustrative summary: rate per hour and one policy, as a worker sees them before accepting. */}
          <div className="rounded-panel bg-card p-5 text-ink shadow-soft">
            <SampleTag />
            <p className="mt-3 text-sm">
              <span className="font-semibold">{POSITION_LABELS[sampleGig.position]}</span>
              {' · '}
              <span className="font-semibold">{`${formatMoney(sampleGig.hourlyRateCents)}${g.perHour}`}</span>
            </p>
            <div className="mt-2">
              <TipBadge policy={sampleGig.tipPolicy} />
            </div>
          </div>
        </div>

        <ul className="mt-10 grid gap-4 md:grid-cols-3">
          {POLICIES.map((key) => (
            <li key={key} className="rounded-panel border border-canvas/25 bg-canvas/5 p-6">
              <h3 className="text-lg font-semibold">{t.tipPolicies[key].name}</h3>
              <p className="mt-2 leading-7 text-canvas/85">{t.tipPolicies[key].body}</p>
            </li>
          ))}
        </ul>

        <p className="mt-8 text-lg font-semibold">{g.tipsOutsideApp}</p>
      </div>
    </section>
  );
}
