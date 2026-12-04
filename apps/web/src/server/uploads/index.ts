// Request-side wiring for uploads (T1104). Server-only: holds the Blob token.
import 'server-only';
import { db } from '../../lib/db';
import { env } from '../../lib/env';
import { marketplace, restaurantContext } from '../clients';
import { vercelBlobStore, type BlobStore } from './blob';
import { prismaImageRepo } from './repo';
import type { AccessDeps, UploadDeps } from './service';

/** The private Blob store, or null when BLOB_READ_WRITE_TOKEN is not set (uploads disabled). */
export function blobStore(): BlobStore | null {
  const token = env().BLOB_READ_WRITE_TOKEN;
  return token ? vercelBlobStore(token) : null;
}

export function uploadDeps(): UploadDeps {
  return {
    repo: prismaImageRepo(db()),
    blob: blobStore(),
    origin: new URL(env().APP_URL).origin,
    now: () => new Date(),
    log: (message) => console.warn(message),
  };
}

/** Restaurants the user runs (ACTIVE OWNER or MANAGER), and the marketplace question asked with that membership. */
export function accessDeps(): AccessDeps {
  return {
    async managedRestaurants(userId) {
      const rows = await db().membership.findMany({
        where: { userId, status: 'ACTIVE', role: { in: ['OWNER', 'MANAGER'] } },
        select: { restaurantId: true, role: true },
        orderBy: { restaurantId: 'asc' },
      });
      return rows.map((r) => ({ restaurantId: r.restaurantId, role: r.role === 'OWNER' ? 'OWNER' : 'MANAGER' }));
    },
    async workerVisibleTo(membership, workerUserId) {
      const res = await marketplace().workerVisibility(restaurantContext(membership), workerUserId, membership.restaurantId);
      return res.visible;
    },
  };
}
