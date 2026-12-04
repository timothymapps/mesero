import type { ShiftStatus } from '@mesero/contracts';
import { esPR } from '@mesero/ui';
import { Badge } from 'components/ui/badge';
import { cn } from 'lib/utils';

export type PillStatus = keyof typeof esPR.common.shiftStatus;

export type StatusPillProps = {
  status: PillStatus;
  /** Overrides the default Spanish label; it must still be visible text, colour is only supplementary. */
  label?: string;
  className?: string;
};

/**
 * Small labelled shift-status pill (style guide, Calendar). The text label is always rendered, so the status is
 * readable without colour (WCAG 1.4.1); the colour pairs are the guide's and are checked by tokens.test.ts.
 */
export function StatusPill({ status, label, className }: StatusPillProps) {
  const text = label?.trim() ? label : esPR.common.shiftStatus[status];
  return (
    <Badge variant={status} data-status={status} className={cn('leading-5', className)}>
      {text}
    </Badge>
  );
}

/**
 * Maps an existing shift to a pill (MIGRATION_PLAN M12): Cancelado = CANCELLED, Pendiente = DRAFT (not yet
 * published), Abierto = published with no assignee, Confirmado = published/assigned with an assignee. COMPLETED has
 * no pill in the guide, so it returns null.
 */
export function pillStatusForShift(status: ShiftStatus, hasAssignee: boolean): PillStatus | null {
  switch (status) {
    case 'CANCELLED':
      return 'cancelled';
    case 'DRAFT':
      return 'pending';
    case 'PUBLISHED':
    case 'ASSIGNED':
      return hasAssignee ? 'confirmed' : 'open';
    default:
      return null;
  }
}
