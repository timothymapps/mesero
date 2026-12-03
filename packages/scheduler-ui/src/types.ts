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
}
