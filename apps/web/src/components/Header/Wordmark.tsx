import Link from 'next/link';
import { COMPANY_INFO } from 'constants/companyInfo';
import { HibiscusTile } from 'components/brand/HibiscusTile';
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
 * `mark` adds the HibiscusTile (T1809) before the text, inside the same home link. The tile is decorative
 * (aria-hidden), so the link's accessible name stays the brand name. Off by default: the public header and login
 * keep the text-only wordmark.
 */
export default function Wordmark({
  href = '/',
  className,
  tone = 'default',
  mark = false,
}: {
  href?: string;
  className?: string;
  /** `inverse` is for the navy sidebar: all ivory, because flag red on navy is too low-contrast for text. */
  tone?: 'default' | 'inverse';
  /** Show the HibiscusTile beside the text (T1809). Default off. */
  mark?: boolean;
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
      {mark ? (
        // 28 px square. The link is min-h-11 (44 px), so the tile fits inside the existing bar height. A margin, not a
        // flex gap, separates it, so the lead and the PR accent stay joined.
        <HibiscusTile tone={inverse ? 'inverse' : 'default'} className="mr-2 h-7 w-7 shrink-0" />
      ) : null}
      {lead}
      {accent ? <span className={inverse ? undefined : 'text-flag'}>{accent}</span> : null}
    </Link>
  );
}
