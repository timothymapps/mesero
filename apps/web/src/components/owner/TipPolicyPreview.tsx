import { esPR } from '@mesero/ui/i18n';
import type { TipPolicyValue } from '../Forms/restaurantSchemas';

/** Reuses the public tip-policy copy so owners see exactly what workers see. */
export const TIP_POLICY_COPY: Record<TipPolicyValue, { name: string; body: string }> = {
  POOLED: esPR.home.tipPolicies.pozoComun,
  INDIVIDUAL: esPR.home.tipPolicies.individuales,
  NONE: esPR.home.tipPolicies.sinPropinas,
};

type TipPolicyPreviewProps = {
  tipPolicy: TipPolicyValue;
  tipNote?: string | null;
};

export function TipPolicyPreview({ tipPolicy, tipNote }: TipPolicyPreviewProps) {
  const copy = TIP_POLICY_COPY[tipPolicy];
  const note = tipNote?.trim() ?? '';
  return (
    <section aria-labelledby="tip-preview-title" className="rounded-panel border border-divider bg-warm p-4">
      <h3 id="tip-preview-title" className="text-sm font-semibold text-foreground">
        {esPR.owner.preview.title}
      </h3>
      <p className="mt-2 font-semibold text-foreground">{copy.name}</p>
      <p className="text-sm text-muted-foreground">{copy.body}</p>
      {note ? <p className="mt-2 text-sm text-muted-foreground">{note}</p> : null}
    </section>
  );
}
