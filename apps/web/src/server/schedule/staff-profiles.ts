// What the shift editor's suggestions ("Sugeridos", T1601) know from each ACTIVE staff member's worker profile: their
// positions and scheduling preferences (preferred days, time bands, weekly maximum, shift length). Marketplace
// POST /workers/summaries, members only. Advisory like the availability: if Marketplace cannot be read, the board still
// loads and the suggestions rank without profiles. Only those fields reach the browser: no photo, bio, rating or name.
import 'server-only';
import type { StaffDto } from '@mesero/contracts';
import type { StaffProfile } from 'components/schedule/board/editor';
import { marketplace, ServiceError, ServiceUnavailableError, type CallContext } from 'server/clients';

/** Marketplace takes at most this many ids per call. */
const CHUNK = 200;

/** Profiles keyed by staffId; people without a worker profile are absent. */
export async function loadStaffProfiles(
  ctx: CallContext,
  restaurantId: string,
  staff: readonly StaffDto[],
): Promise<Record<string, StaffProfile>> {
  const staffOf = new Map<string, string[]>();
  for (const s of staff) {
    if (s.status === 'ACTIVE') staffOf.set(s.userId, [...(staffOf.get(s.userId) ?? []), s.staffId]);
  }
  const userIds = [...staffOf.keys()];
  const out: Record<string, StaffProfile> = {};
  try {
    for (let i = 0; i < userIds.length; i += CHUNK) {
      const items = await marketplace().workerSummaries(ctx, { restaurantId, userIds: userIds.slice(i, i + CHUNK) });
      for (const w of items) {
        const profile: StaffProfile = { positions: w.positions, schedule: w.schedule ?? null };
        for (const staffId of staffOf.get(w.userId) ?? []) out[staffId] = profile;
      }
    }
  } catch (error) {
    if (error instanceof ServiceError || error instanceof ServiceUnavailableError) return {};
    throw error;
  }
  return out;
}
