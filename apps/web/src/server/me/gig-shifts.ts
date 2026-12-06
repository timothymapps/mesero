// Booked gigs for Mis turnos (T1505): the signed-in worker's CONFIRMED matches that have not ended and start inside the
// window, with the restaurant's name (public) and "Cómo llegar" from revealLocation (T1500), which decides from Core's
// own records (the live BOOKING grant), not from this list.
import 'server-only';
import type { PositionCode } from '@mesero/contracts';
import { db } from 'lib/db';
import { revealLocation, type RestaurantLocation } from 'server/authz';
import { marketplace, workerContext } from 'server/clients';

export interface GigShiftRow {
  matchId: string;
  restaurantId: string;
  restaurantName: string;
  startAt: string;
  endAt: string;
  positionCode: PositionCode | null;
  location: RestaurantLocation | null;
}

/** Throws ServiceError / ServiceUnavailableError when Marketplace cannot answer; the page shows a notice. */
export async function loadMyGigShifts(userId: string, now: Date, windowDays: number): Promise<GigShiftRow[]> {
  const to = now.getTime() + windowDays * 86_400_000;
  const matches = (await marketplace().listMatches(workerContext(userId), { role: 'worker', status: 'CONFIRMED' })).filter(
    (m) => m.workerUserId === userId && Date.parse(m.endAt) > now.getTime() && Date.parse(m.startAt) < to,
  );
  if (matches.length === 0) return [];
  const ids = [...new Set(matches.map((m) => m.restaurantId))];
  const [restaurants, locations] = await Promise.all([
    db().restaurant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    Promise.all(ids.map(async (id) => [id, await revealLocation(id)] as const)),
  ]);
  const names = new Map(restaurants.map((r) => [r.id, r.name]));
  const where = new Map(locations);
  return matches
    .map((m) => ({
      matchId: m.id,
      restaurantId: m.restaurantId,
      restaurantName: names.get(m.restaurantId) ?? '',
      startAt: m.startAt,
      endAt: m.endAt,
      positionCode: m.positionCode ?? null,
      location: where.get(m.restaurantId) ?? null,
    }))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}
