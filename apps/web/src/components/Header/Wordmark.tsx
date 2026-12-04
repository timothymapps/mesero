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
export default function Wordmark({ href = '/', className }: { href?: string; className?: string }) {
  const { lead, accent } = splitWordmark(COMPANY_INFO.name);
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex min-h-11 items-center font-display text-2xl font-[650] leading-none tracking-tight text-ink',
        className,
      )}
    >
      {lead}
      {accent ? <span className="text-flag">{accent}</span> : null}
    </Link>
  );
}
