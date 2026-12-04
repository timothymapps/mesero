// Upload records (T1104), on core.stored_image. A row says which worker (PHOTO) or restaurant (LOGO) an upload
// belongs to: the image route's access check and the "delete the old blob on replace" step both read it, so neither
// trusts a URL that a profile or restaurant happens to hold.
import type { PrismaClient } from '../../generated/prisma/client';
import type { ImageKindValue } from './urls';

export interface StoredImageRef {
  id: string;
  kind: ImageKindValue;
  subjectId: string;
}

export const UPLOAD_LIMIT_PER_HOUR = 10;
const HOUR_MS = 60 * 60 * 1000;

export interface ImageRepo {
  /**
   * Per-user rate limit and reservation in one step: counts the user's uploads in the last hour (every attempt,
   * replaced or failed ones included) and, when under `limit`, records the new upload. Serialized per user.
   */
  reserve(input: { id: string; kind: ImageKindValue; subjectId: string; uploadedBy: string; now: Date }, limit: number): Promise<boolean>;
  /** A live (not deleted) upload. */
  find(kind: ImageKindValue, id: string): Promise<StoredImageRef | null>;
  /** Live uploads of this subject and kind. */
  liveFor(kind: ImageKindValue, subjectId: string): Promise<StoredImageRef[]>;
  markDeleted(ids: readonly string[], now: Date): Promise<void>;
}

export function prismaImageRepo(prisma: PrismaClient): ImageRepo {
  return {
    async reserve({ id, kind, subjectId, uploadedBy, now }, limit) {
      return prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'upload:' + uploadedBy}))`;
        const recent = await tx.storedImage.count({
          where: { uploadedBy, createdAt: { gt: new Date(now.getTime() - HOUR_MS) } },
        });
        if (recent >= limit) return false;
        await tx.storedImage.create({ data: { id, kind, subjectId, uploadedBy, createdAt: now } });
        return true;
      });
    },
    async find(kind, id) {
      return prisma.storedImage.findFirst({
        where: { id, kind, deletedAt: null },
        select: { id: true, kind: true, subjectId: true },
      });
    },
    async liveFor(kind, subjectId) {
      return prisma.storedImage.findMany({
        where: { kind, subjectId, deletedAt: null },
        select: { id: true, kind: true, subjectId: true },
      });
    },
    async markDeleted(ids, now) {
      if (ids.length === 0) return;
      await prisma.storedImage.updateMany({ where: { id: { in: [...ids] }, deletedAt: null }, data: { deletedAt: now } });
    },
  };
}

/** In-memory repo for tests. */
export function memoryImageRepo(): ImageRepo & {
  rows: (StoredImageRef & { uploadedBy: string; createdAt: Date; deletedAt: Date | null })[];
} {
  const rows: (StoredImageRef & { uploadedBy: string; createdAt: Date; deletedAt: Date | null })[] = [];
  const pick = ({ id, kind, subjectId }: StoredImageRef): StoredImageRef => ({ id, kind, subjectId });
  return {
    rows,
    async reserve({ id, kind, subjectId, uploadedBy, now }, limit) {
      const recent = rows.filter((r) => r.uploadedBy === uploadedBy && r.createdAt.getTime() > now.getTime() - HOUR_MS);
      if (recent.length >= limit) return false;
      rows.push({ id, kind, subjectId, uploadedBy, createdAt: now, deletedAt: null });
      return true;
    },
    async find(kind, id) {
      const r = rows.find((x) => x.id === id && x.kind === kind && !x.deletedAt);
      return r ? pick(r) : null;
    },
    async liveFor(kind, subjectId) {
      return rows.filter((x) => x.kind === kind && x.subjectId === subjectId && !x.deletedAt).map(pick);
    },
    async markDeleted(ids, now) {
      for (const r of rows) if (ids.includes(r.id) && !r.deletedAt) r.deletedAt = now;
    },
  };
}
