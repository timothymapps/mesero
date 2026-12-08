// "Ya tienes un turno a esa hora." (T1501, T1816): the signed-in worker's busy check for gigs. The gig page and the board
// both use it, so the card, the sheet and /gigs/[id] agree. Marketplace answers a boolean per posting.
import { marketplace, workerContext } from './index';

/** Is the worker already busy in this gig's window? A failed check counts as free: apply still checks on the server. */
export async function busyForGig(userId: string, gigId: string): Promise<boolean> {
  try {
    return (await marketplace().applyCheck(workerContext(userId), gigId)).busy;
  } catch {
    return false;
  }
}

/** The ids of the gigs the worker is busy for. One check per gig, run in parallel, once per page load. */
export async function busyGigIds(userId: string, gigIds: readonly string[]): Promise<Set<string>> {
  const flags = await Promise.all(gigIds.map((id) => busyForGig(userId, id)));
  return new Set(gigIds.filter((_, i) => flags[i]));
}
