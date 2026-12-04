// Worker list for Pago automático (T1105). The ids come from the restaurant's charges (Payments); the display
// summary (name, photo) comes from Marketplace matches with role=restaurant. Both reads are capped at 200 today
// (Payments charges, Marketplace matches), so a restaurant with more than 200 charged shifts sees a partial list.
// Server-only: it reads through the service clients.
import type { ChargesDto, WorkerSummaryDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { workerName } from 'components/find-staff/format';
import { marketplace, ServiceError, ServiceUnavailableError, type CallContext } from 'server/clients';

export type AutoPayWorkerRow = {
  userId: string;
  /** "Ana R." from the worker summary, or null when Marketplace has no summary for this worker. */
  name: string | null;
  photoUrl: string | null;
  /** Charged shifts for this restaurant ("Trabajó N turnos"). */
  shifts: number;
};

/** Distinct worker ids in the charges, each with its shift count. */
export function workerShiftCounts(items: ChargesDto['items']): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.workerUserId, (counts.get(item.workerUserId) ?? 0) + 1);
  return counts;
}

/**
 * The checklist rows for SELECTED. Marketplace being down is not an error here: the rows still list every worker,
 * just without names and photos, which is what the owner needs to decide the rest.
 */
export async function autoPayWorkerRows(ctx: CallContext, items: ChargesDto['items']): Promise<AutoPayWorkerRow[]> {
  const summaries = await workerSummaries(ctx);
  const fallback = esPR.payments.autoPay.workerFallback;
  const rows = [...workerShiftCounts(items)].map(([userId, shifts]) => {
    const summary = summaries.get(userId) ?? null;
    return { userId, name: summary ? workerName(summary) : null, photoUrl: summary?.photoUrl ?? null, shifts };
  });
  return rows.sort((a, b) => (a.name ?? fallback).localeCompare(b.name ?? fallback, 'es-PR'));
}

async function workerSummaries(ctx: CallContext): Promise<Map<string, WorkerSummaryDto>> {
  const summaries = new Map<string, WorkerSummaryDto>();
  try {
    const matches = await marketplace().listMatches(ctx, { role: 'restaurant' });
    for (const match of matches) if (match.worker) summaries.set(match.workerUserId, match.worker);
  } catch (e) {
    if (!(e instanceof ServiceError) && !(e instanceof ServiceUnavailableError)) throw e;
  }
  return summaries;
}
