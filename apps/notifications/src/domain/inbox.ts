// The caller's in-app notifications list (T1822). GET /api/v1/deliveries/me, POST /api/v1/deliveries/me/seen.
//
// Source: the delivery rows already written by the pipeline (notify.ts), which hold the rendered title, body and
// url. One entry per event: a user can have more than one row for an event (one per channel), so the newest row of
// each event stands for it. Shift reminders ("Tu turno empieza pronto", eventId `reminder:…`) are left out: the
// pending one is in the future and the shift itself is in Mis turnos. Every status is listed, SKIPPED included (no
// push or SMS reached the person; this list is where they can still read it).
// Unread: one `inbox_seen` row per user; entries created after its `seenAt` are unread. Marking only moves it forward
// and never past now, so a later call with an older `upTo` (another tab) cannot bring entries back as unread.
// Never reads SmsContact; `body` is the rendered text, which carries no phone (templates.ts).
import { MarkNotificationsSeenBody, NotificationInboxQuery, type NotificationInboxDto } from '@mesero/contracts';
import type { PrismaClient } from '../generated/prisma/client';
import { schemaOf } from '../lib/db';
import { NotificationsError, parseInput } from '../server/errors';

/** Event ids of shift reminders (templates.ts `reminderPrefix`). Matched with LIKE: no `%` or `_` inside. */
const REMINDER_LIKE = 'reminder:%';

interface CursorPos {
  /** createdAt of the last entry, ISO. */
  c: string;
  /** id of the last entry's delivery row. */
  i: string;
}

const encodeCursor = (pos: CursorPos): string => Buffer.from(JSON.stringify(pos), 'utf8').toString('base64url');

function decodeCursor(raw: string): CursorPos {
  const bad = () => new NotificationsError('VALIDATION', 'invalid cursor', { cursor: 'invalid cursor' });
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw bad();
  }
  const o = parsed as Partial<CursorPos> | null;
  if (!o || typeof o !== 'object' || typeof o.c !== 'string' || typeof o.i !== 'string') throw bad();
  if (Number.isNaN(Date.parse(o.c))) throw bad();
  return { c: o.c, i: o.i };
}

/** The newest-first page of the caller's notifications, one per event, with unread flags and the unread total. */
export async function listInbox(prisma: PrismaClient, userId: string, rawQuery: unknown): Promise<NotificationInboxDto> {
  const q = parseInput(NotificationInboxQuery, rawQuery);
  const cursor = q.cursor ? decodeCursor(q.cursor) : null;
  const table = `"${schemaOf(prisma)}"."delivery"`;
  // DISTINCT ON picks each event's newest row first; the keyset applies after the collapse, so an event never
  // shows up again on a later page through its other rows.
  const reps = `SELECT DISTINCT ON (event_id) id, created_at FROM ${table}
      WHERE user_id = $1 AND event_id NOT LIKE '${REMINDER_LIKE}'
      ORDER BY event_id, created_at DESC, id DESC`;
  const [seen, pageIds] = await Promise.all([
    prisma.inboxSeen.findUnique({ where: { userId }, select: { seenAt: true } }),
    prisma.$queryRawUnsafe<{ id: string }[]>(
      `WITH reps AS (${reps})
       SELECT id FROM reps
       WHERE $2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::text)
       ORDER BY created_at DESC, id DESC
       LIMIT $4`,
      userId,
      cursor ? new Date(cursor.c) : null,
      cursor?.i ?? null,
      q.limit + 1,
    ),
  ]);
  const seenAt = seen?.seenAt ?? null;
  const [unread] = await prisma.$queryRawUnsafe<{ n: number }[]>(
    `WITH reps AS (${reps}) SELECT count(*)::int AS n FROM reps WHERE $2::timestamptz IS NULL OR created_at > $2::timestamptz`,
    userId,
    seenAt,
  );

  const hasMore = pageIds.length > q.limit;
  const ids = pageIds.slice(0, q.limit).map((r) => r.id);
  const rows = await prisma.delivery.findMany({
    where: { id: { in: ids }, userId },
    select: { id: true, eventId: true, template: true, title: true, body: true, url: true, createdAt: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = ids.map((id) => byId.get(id)).filter((r) => r !== undefined);
  const last = ordered[ordered.length - 1];
  return {
    items: ordered.map((r) => ({
      id: r.id,
      eventId: r.eventId,
      template: r.template,
      title: r.title,
      body: r.body,
      url: r.url,
      createdAt: r.createdAt.toISOString(),
      unread: seenAt === null || r.createdAt > seenAt,
    })),
    nextCursor: hasMore && last ? encodeCursor({ c: last.createdAt.toISOString(), i: last.id }) : null,
    unreadCount: unread?.n ?? 0,
  };
}

/** Moves the caller's read mark to `upTo` (capped at now); never backwards. */
export async function markInboxSeen(prisma: PrismaClient, userId: string, input: unknown, now: Date): Promise<void> {
  const body = parseInput(MarkNotificationsSeenBody, input);
  const upTo = new Date(Math.min(Date.parse(body.upTo), now.getTime()));
  const table = `"${schemaOf(prisma)}"."inbox_seen"`;
  await prisma.$executeRawUnsafe(
    `INSERT INTO ${table} AS s (user_id, seen_at, updated_at) VALUES ($1, $2::timestamptz, $3::timestamptz)
     ON CONFLICT (user_id) DO UPDATE SET seen_at = GREATEST(s.seen_at, EXCLUDED.seen_at), updated_at = EXCLUDED.updated_at`,
    userId,
    upTo,
    now,
  );
}
