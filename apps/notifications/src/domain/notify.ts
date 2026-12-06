// The notification pipeline (T700).
//
// handleEvent: one inbound event → zero or more Delivery rows, inside consumeOnce (a redelivered event id
//   changes nothing). For each recipient, ONE channel is chosen: the first of PUSH, SMS that the user has not
//   switched off and can be reached on. Nobody reachable → a SKIPPED row, so the attempt is visible and deduped.
//   The (eventId, userId, channel) unique key is the second dedupe line. Non-urgent messages created inside the
//   user's quiet hours get send_after = the end of the window.
// Shift events also keep one pending reminder per shift, REMINDER_LEAD_MS before it starts (templates.ts).
// core.user.phone_verified is the only phone input: it upserts SmsContact and is never echoed anywhere.
// core.membership.* with role OWNER or MANAGER maintains restaurant_owner (T1605; an OWNER gets no message, a MANAGER
//   gets the usual membership message). payments.charge.failed goes to the restaurant's active owners; time-off and
//   swap requests go to the active owners and managers (never the requester). Both are read from that table when the
//   event arrives; a redelivery is 'duplicate'.
//
// sendDue: the cron sender. Claims due PENDING rows with FOR UPDATE SKIP LOCKED and a lease (send_after moves
//   forward while a send is in flight), sends outside the transaction, then marks SENT, retries with backoff,
//   or FAILED after MAX_ATTEMPTS. A crash mid-send means at most one extra attempt after the lease.
import { consumeOnce, type ConsumeResult } from '@mesero/events';
import { EVENT_PAYLOADS, type EventEnvelope } from '@mesero/contracts';
import type { Channel, ChannelName } from '../channels/channel';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { schemaOf } from '../lib/db';
import { notificationsEventsDb } from '../lib/events';
import { sendAfter } from './quiet-hours';
import { notificationsFor, reminderPlan, reminderPrefix, type Message } from './templates';

/** Order of preference: push first (free, instant), SMS as the fallback. Email is not a channel yet. */
export const CHANNEL_ORDER: readonly ChannelName[] = ['PUSH', 'SMS'];
export const MAX_ATTEMPTS = 5;
export const LEASE_MS = 5 * 60_000;
export const SEND_BATCH = 50;

export interface NotifyDeps {
  prisma: PrismaClient;
  channels: Partial<Record<ChannelName, Channel>>;
  now: () => Date;
}

/** Applies one event. 'ignored' for types that notify nobody (and are not the phone event). */
export async function handleEvent(deps: NotifyDeps, event: EventEnvelope): Promise<ConsumeResult | 'ignored'> {
  const db = notificationsEventsDb(deps.prisma);
  if (event.type === 'core.user.phone_verified') {
    const p = EVENT_PAYLOADS['core.user.phone_verified'].parse(event.data);
    return consumeOnce(db, event, async (tx) => {
      await tx.smsContact.upsert({
        where: { userId: p.userId },
        // A new number is a fresh consent: opting out was for the old one.
        create: { userId: p.userId, phoneE164: p.phoneE164, version: event.aggregateVersion },
        update: { phoneE164: p.phoneE164, optedOut: false, version: event.aggregateVersion },
      });
    });
  }

  // The read-model write for a membership event (T1605). Owners are recorded and never welcomed (T1106).
  let staffWrite: { membership: MembershipRef; write: StaffWrite } | null = null;
  if (event.type === 'core.membership.activated' || event.type === 'core.membership.ended') {
    const m = EVENT_PAYLOADS['core.membership.activated'].parse(event.data);
    const active = event.type === 'core.membership.activated';
    if (m.role === 'OWNER') {
      return consumeOnce(db, event, async (tx) => {
        await writeStaffRecord(tx, m, { kind: 'upsert', role: 'OWNER', active });
      });
    }
    if (m.role === 'MANAGER') staffWrite = { membership: m, write: { kind: 'upsert', role: 'MANAGER', active } };
    // A membership re-activated as staff (it was a manager before) is no longer a manager.
    else if (active) staffWrite = { membership: m, write: { kind: 'deactivate-manager' } };
  }

  const notifications = notificationsFor(event, await recipientsOf(deps, event));
  const now = deps.now();
  const reminder = reminderPlan(event, now);
  if (notifications.length === 0 && !reminder) return 'ignored';

  // Channel choice reads other tables (subscriptions, contacts), so it happens before the transaction.
  const rows: Prisma.DeliveryCreateManyInput[] = [];
  for (const n of notifications) {
    const choice = await chooseChannel(deps, n.userId);
    rows.push({
      userId: n.userId,
      eventId: event.id,
      template: n.message.template,
      title: n.message.title,
      body: n.message.body,
      url: n.message.url,
      urgent: n.message.urgent,
      channel: choice?.channel ?? 'PUSH',
      status: choice ? ('PENDING' as const) : ('SKIPPED' as const),
      error: choice ? null : 'NO_CHANNEL',
      sendAfter: choice && !n.message.urgent ? sendAfter(now, choice.quiet) : now,
      createdAt: now,
    });
  }
  const keep = reminder?.keep;
  const keepChoice = keep ? await chooseChannel(deps, keep.userId) : null;

  return consumeOnce(db, event, async (tx) => {
    if (rows.length > 0) await tx.delivery.createMany({ data: rows, skipDuplicates: true });
    if (staffWrite) await writeStaffRecord(tx, staffWrite.membership, staffWrite.write);
    if (!reminder) return;
    // One pending reminder per shift: drop every other pending one (old time, old person, cancelled).
    await tx.delivery.deleteMany({
      where: {
        eventId: { startsWith: reminderPrefix(reminder.shiftId) },
        status: 'PENDING',
        ...(keep ? { NOT: { eventId: keep.eventId, userId: keep.userId } } : {}),
      },
    });
    if (keep && keepChoice) {
      await tx.delivery.createMany({
        data: [
          {
            userId: keep.userId,
            eventId: keep.eventId,
            channel: keepChoice.channel,
            template: keep.message.template,
            title: keep.message.title,
            body: keep.message.body,
            url: keep.message.url,
            urgent: true,
            sendAfter: keep.sendAfter,
            createdAt: now,
          },
        ],
        skipDuplicates: true,
      });
    }
  });
}

type StaffWrite = { kind: 'upsert'; role: 'OWNER' | 'MANAGER'; active: boolean } | { kind: 'deactivate-manager' };

/** Writes one restaurant_owner row (or deactivates a manager row) inside the consumer's transaction. */
type MembershipRef = { membershipId: string; restaurantId: string; userId: string };

async function writeStaffRecord(tx: Prisma.TransactionClient, m: MembershipRef, write: StaffWrite): Promise<void> {
  if (write.kind === 'deactivate-manager') {
    await tx.restaurantOwner.updateMany({ where: { membershipId: m.membershipId, role: 'MANAGER' }, data: { active: false } });
    return;
  }
  const { role, active } = write;
  await tx.restaurantOwner.upsert({
    where: { membershipId: m.membershipId },
    create: { membershipId: m.membershipId, restaurantId: m.restaurantId, userId: m.userId, role, active },
    update: { restaurantId: m.restaurantId, userId: m.userId, role, active },
  });
}

/**
 * Who gets the restaurant-side messages of an event. Owners only: `payments.charge.failed`. Owners and managers
 * (T1605): time-off and swap requests, and a DRAFT `calendar.occupancy.conflict` (T1606). This is the one recipient
 * helper for restaurant-side messages; the requester / clashing person is left out by the templates.
 */
const OWNER_ONLY_EVENTS: ReadonlySet<string> = new Set(['payments.charge.failed']);
const OWNER_AND_MANAGER_EVENTS: ReadonlySet<string> = new Set([
  'workforce.time_off.requested',
  'workforce.swap.requested',
  'calendar.occupancy.conflict',
]);
const OWNER_EVENTS: ReadonlySet<string> = new Set([...OWNER_ONLY_EVENTS, ...OWNER_AND_MANAGER_EVENTS]);

async function recipientsOf(deps: NotifyDeps, event: EventEnvelope): Promise<string[]> {
  const roles = OWNER_ONLY_EVENTS.has(event.type) ? ['OWNER'] : OWNER_AND_MANAGER_EVENTS.has(event.type) ? ['OWNER', 'MANAGER'] : null;
  if (!roles) return [];
  const restaurantId = ownerRestaurantOf(event);
  if (!restaurantId) return [];
  const rows = await deps.prisma.restaurantOwner.findMany({
    where: { restaurantId, active: true, role: { in: roles } },
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}

/**
 * The restaurant an owner-facing event is about (each payload validated against its contract), or null when no
 * owner is told. A conflict reaches owners only when it is a DRAFT and names its restaurant (older events do not).
 */
function ownerRestaurantOf(event: EventEnvelope): string | null {
  if (!OWNER_EVENTS.has(event.type)) return null;
  if (event.type === 'calendar.occupancy.conflict') {
    const o = EVENT_PAYLOADS['calendar.occupancy.conflict'].parse(event.data);
    return o.status === 'DRAFT' ? (o.restaurantId ?? null) : null;
  }
  if (event.type === 'payments.charge.failed') return EVENT_PAYLOADS['payments.charge.failed'].parse(event.data).restaurantId;
  if (event.type === 'workforce.swap.requested') return EVENT_PAYLOADS['workforce.swap.requested'].parse(event.data).restaurantId;
  return EVENT_PAYLOADS['workforce.time_off.requested'].parse(event.data).restaurantId;
}

interface Choice {
  channel: ChannelName;
  quiet: { quietStart: number | null; quietEnd: number | null; timezone: string } | null;
}

async function chooseChannel(deps: NotifyDeps, userId: string): Promise<Choice | null> {
  const prefs = await deps.prisma.preference.findMany({ where: { userId } });
  for (const name of CHANNEL_ORDER) {
    const channel = deps.channels[name];
    if (!channel) continue;
    const pref = prefs.find((p) => p.channel === name);
    if (pref && !pref.enabled) continue;
    if (!(await channel.available(userId))) continue;
    return { channel: name, quiet: pref ?? prefs[0] ?? null };
  }
  return null;
}

export interface SendSummary {
  sent: number;
  retried: number;
  failed: number;
}

/** Sends the due deliveries (at most `limit`). */
export async function sendDue(deps: NotifyDeps, limit = SEND_BATCH): Promise<SendSummary> {
  const now = deps.now();
  const table = `"${schemaOf(deps.prisma)}"."delivery"`;
  const claimed = await deps.prisma.$transaction(async (tx) => {
    const due = await tx.$queryRawUnsafe<{ id: string }[]>(
      `SELECT id FROM ${table} WHERE status = 'PENDING' AND send_after <= $1
       ORDER BY send_after, id LIMIT $2 FOR UPDATE SKIP LOCKED`,
      now,
      limit,
    );
    if (due.length === 0) return [];
    const ids = due.map((d) => d.id);
    await tx.delivery.updateMany({
      where: { id: { in: ids } },
      data: { attempts: { increment: 1 }, sendAfter: new Date(now.getTime() + LEASE_MS) },
    });
    return tx.delivery.findMany({ where: { id: { in: ids } } });
  });

  const summary: SendSummary = { sent: 0, retried: 0, failed: 0 };
  for (const d of claimed) {
    const channel = deps.channels[d.channel as ChannelName];
    const message: Message = { template: d.template, title: d.title, body: d.body, url: d.url ?? '/', urgent: d.urgent };
    let result: Awaited<ReturnType<Channel['send']>>;
    try {
      result = channel ? await channel.send(d.userId, message) : { ok: false, retryable: false, error: 'CHANNEL_NOT_CONFIGURED' };
    } catch (e) {
      result = { ok: false, retryable: true, error: e instanceof Error ? e.name : 'SEND_ERROR' };
    }
    if (result.ok) {
      await deps.prisma.delivery.update({ where: { id: d.id }, data: { status: 'SENT', error: null, sentAt: now } });
      summary.sent++;
    } else if (result.retryable && d.attempts < MAX_ATTEMPTS) {
      // Backoff: 1, 2, 4, 8 minutes after attempts 1..4.
      const wait = 60_000 * 2 ** (d.attempts - 1);
      await deps.prisma.delivery.update({
        where: { id: d.id },
        data: { error: result.error.slice(0, 200), sendAfter: new Date(now.getTime() + wait) },
      });
      summary.retried++;
    } else {
      await deps.prisma.delivery.update({ where: { id: d.id }, data: { status: 'FAILED', error: result.error.slice(0, 200) } });
      summary.failed++;
    }
  }
  return summary;
}
