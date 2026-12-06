// Props contract — FROZEN by T520 (docs/plan/scheduler.md, docs/plan/scheduler-decision.md).
// Changing it needs an orchestrator decision; the adapter in apps/web depends on it.
import type { ReactNode } from 'react';

export type SchedulerTone = 'default' | 'gig' | 'open' | 'draft' | 'conflict' | 'cancelled';

export interface SchedulerResource {
  id: string;
  label: string;
  group?: string;
  avatarUrl?: string;
}

export interface SchedulerShift {
  id: string;
  /** null → open shift, shown in the "Turnos abiertos" row. */
  resourceId: string | null;
  /** ISO 8601 UTC. */
  start: string;
  end: string;
  label: string;
  tone: SchedulerTone;
  readOnly?: boolean;
  version: number;
  meta?: Record<string, unknown>;
}

/**
 * Availability cue for one person on one day (T1600 week grid; T1604 hourly view and agenda, added as optional props
 * only). `available` shades the day; `text` (e.g. "Disponible 4:00–12:00 a. m.") is always shown in the view, so the
 * shading is never the only signal.
 */
export interface SchedulerCellNote {
  available: boolean;
  text: string;
}

export interface SchedulerProps {
  /** Restaurant IANA zone, e.g. "America/Puerto_Rico". All layout uses this zone, never the browser's. */
  timezone: string;
  view: 'day' | 'week';
  /** Anchor date YYYY-MM-DD (week view shows the Monday–Sunday week containing it). */
  date: string;
  resources: SchedulerResource[];
  shifts: SchedulerShift[];
  /** Default 15. */
  snapMinutes?: 15 | 30;
  /** Visible window per day; defaults 6..26 (06:00 to 02:00 next day, for overnight service). */
  dayStartHour?: number;
  dayEndHour?: number;
  onCreate(input: { resourceId: string | null; start: string; end: string }): Promise<void>;
  onMove(input: { id: string; version: number; resourceId: string | null; start: string; end: string }): Promise<void>;
  onResize(input: { id: string; version: number; start: string; end: string }): Promise<void>;
  onSelect(id: string): void;
  onDelete?(id: string): Promise<void>;
  renderShift?(s: SchedulerShift): ReactNode;
  busy?: boolean;
  locale?: 'es-PR';
  /** Host-supplied header values (acceptance item 7): totals per day (YYYY-MM-DD) and per resource. */
  dayTotals?: Record<string, string>;
  resourceTotals?: Record<string, string>;
  /**
   * Availability cues (T1604, optional, additive): resource id → day (YYYY-MM-DD) → cue. The hourly view shades the
   * day column of that person's row and prints the text; the agenda marks that person's cards and lists the people
   * available each day. Days or people without a note are not shaded.
   */
  cellNotes?: Readonly<Record<string, Readonly<Record<string, SchedulerCellNote>>>>;
  /** A short line under a person's name (T1604, optional), e.g. "Sin disponibilidad compartida". */
  rowNotes?: Readonly<Record<string, string>>;
}
