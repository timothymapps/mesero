import { esPR } from '@mesero/ui/i18n';
import { Badge } from 'components/ui/badge';
import { mismatchLines, type MismatchPrefs } from './mismatches';
import type { RankedPostingDto } from './types';

/**
 * "Fuera de tus preferencias" chip plus one short line per preference the gig misses (T1306). Renders nothing for a
 * gig within the worker's preferences. The chip is text, so the state never depends on colour alone.
 */
export function PreferenceMismatches({ posting, prefs }: { posting: RankedPostingDto; prefs: MismatchPrefs | null }) {
  const lines = mismatchLines(posting, prefs);
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Badge variant="pending" className="leading-5">
        {esPR.recommend.forYou.outOfPreferences}
      </Badge>
      <ul aria-label={esPR.recommend.mismatchesLabel} className="flex flex-col gap-0.5 text-sm text-muted-foreground">
        {lines.map((line, i) => (
          <li key={`${i}-${line}`}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
