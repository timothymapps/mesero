import Link from 'next/link';
import { COMPANY_INFO } from 'constants/companyInfo';
import { cn } from 'lib/utils';

/**
 * Splits a brand name into the ink lead and the flag-red accent when it ends with "PR" (MeseroPR → Mesero + PR).
 * Any other name is returned whole, without an accent.
 */
export function splitWordmark(name: string): { lead: string; accent: string } {
  const lead = /^(.+)PR$/.exec(name)?.[1];
  return lead ? { lead, accent: 'PR' } : { lead: name, accent: '' };
}

/**
 * Text wordmark until an SVG logo is supplied (M12: logo marks are not vector assets yet). Uses the display face.
 */
export default function Wordmark({
  href = '/',
  className,
  tone = 'default',
}: {
  href?: string;
  className?: string;
  /** `inverse` is for the navy sidebar: all ivory, because flag red on navy is too low-contrast for text. */
  tone?: 'default' | 'inverse';
}) {
  const { lead, accent } = splitWordmark(COMPANY_INFO.name);
  const inverse = tone === 'inverse';
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex min-h-11 items-center font-display text-2xl font-[650] leading-none tracking-tight text-ink',
        inverse && 'text-canvas',
        className,
      )}
    >
      {lead}
      {accent ? <span className={inverse ? undefined : 'text-flag'}>{accent}</span> : null}
    </Link>
  );
}
