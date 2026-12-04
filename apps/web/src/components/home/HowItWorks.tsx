import { esPR } from '@mesero/ui/i18n';
import { SECTION_CLASS } from './links';

const STEPS = ['one', 'two', 'three'] as const;

/** Three story beats in order: plan the week, review rate and tips, coordinate the accepted shift. Static. */
export function HowItWorks() {
  const about = esPR.about;
  return (
    <section id="como-funciona" aria-labelledby="como-funciona-titulo" className={`${SECTION_CLASS} bg-canvas`}>
      <div className="mx-auto max-w-7xl px-6 py-16 sm:py-20 lg:px-8">
        <h2 id="como-funciona-titulo" className="font-display text-3xl font-[650] tracking-tight text-ink sm:text-4xl">
          {about.howTitle}
        </h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step} className="relative rounded-panel border border-border bg-card p-6 shadow-soft">
              <span
                aria-hidden="true"
                className="flex size-10 items-center justify-center rounded-full bg-terracotta/15 font-display text-lg font-bold text-ink"
              >
                {i + 1}
              </span>
              <h3 className="mt-4 text-lg font-semibold text-ink">{esPR.home.stepTitles[step]}</h3>
              <p className="mt-2 leading-7 text-muted-foreground">{about.steps[step]}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
