// Spanish labels for matching reason keys (T606). Unknown keys have no label and are not rendered.
import { esPR } from '@mesero/ui/i18n';

/** The Spanish label for a matching reason key, or null for a key this build does not know. */
export function reasonLabel(key: string): string | null {
  const labels: Record<string, string> = esPR.recommend.reasons;
  return Object.prototype.hasOwnProperty.call(labels, key) ? (labels[key] ?? null) : null;
}
