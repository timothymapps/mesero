import { esPR } from '@mesero/ui/i18n';
import { reasonLabel } from './labels';

/** Reason chips for a ranked item. Keys come from the engine's dictionary; the text comes from es-PR. */
export function ReasonChips({ reasons }: { reasons: readonly string[] }) {
  const labels = reasons.map((key) => reasonLabel(key)).filter((label): label is string => label !== null);
  if (labels.length === 0) return null;
  return (
    <ul aria-label={esPR.recommend.reasonsLabel} className="flex flex-wrap gap-1.5">
      {labels.map((label, i) => (
        <li
          key={`${i}-${label}`}
          className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-800 ring-1 ring-inset ring-gray-200"
        >
          {label}
        </li>
      ))}
    </ul>
  );
}
