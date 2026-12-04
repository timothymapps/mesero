// Display helpers for search cards (T604), in the restaurant zone.
import { townName, type WorkerCardDto } from '@mesero/contracts';
import { formatDayLabel, formatTime, localDayKey } from 'components/schedule/gaps/zone';

/** "Ana R." */
export function workerName(worker: Pick<WorkerCardDto, 'firstName' | 'lastInitial'>): string {
  return `${worker.firstName} ${worker.lastInitial}.`;
}

/** Town names for the card, skipping codes this build does not know. */
export function townNames(codes: readonly string[]): string[] {
  return codes.map((code) => townName(code) ?? null).filter((name): name is string => name !== null);
}

/** "lunes 7 diciembre, 8:00 a.m. – 12:00 p.m." in Puerto Rico time. */
export function formatWindow(startAt: string, endAt: string): string {
  return `${formatDayLabel(localDayKey(startAt))}, ${formatTime(startAt)} – ${formatTime(endAt)}`;
}

/** One decimal, as shown on the card. */
export function formatRating(avg: number): string {
  return avg.toFixed(1);
}
