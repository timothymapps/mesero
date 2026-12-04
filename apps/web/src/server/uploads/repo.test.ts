// core.stored_image on real Postgres (T1104): the per-user limit is serialized, rows of other users and subjects
// stay apart, and deleted rows are no longer found.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { prismaImageRepo, type ImageRepo } from './repo';

const run = CORE_TEST_DB_URL ? describe : describe.skip;
const NOW = new Date('2027-03-01T12:00:00Z');

run('prismaImageRepo (real Postgres)', () => {
  let t: CoreTestDb;
  let repo: ImageRepo;

  beforeAll(async () => {
    t = await createCoreTestDb();
    repo = prismaImageRepo(t.prisma);
  });
  afterAll(async () => {
    await t?.close();
  });

  const reserve = (uploadedBy: string, now = NOW, subjectId = uploadedBy, kind: 'PHOTO' | 'LOGO' = 'PHOTO') =>
    repo.reserve({ id: randomUUID(), kind, subjectId, uploadedBy, now }, 3);

  it('counts every upload of the last hour per user, concurrent attempts included', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => reserve('u-limit')));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await reserve('u-other')).toBe(true);
    // An hour later the window has moved on.
    expect(await reserve('u-limit', new Date(NOW.getTime() + 60 * 60 * 1000 + 1))).toBe(true);
  });

  it('find / liveFor / markDeleted', async () => {
    const id = randomUUID();
    expect(await repo.reserve({ id, kind: 'LOGO', subjectId: 'r-1', uploadedBy: 'u-owner', now: NOW }, 10)).toBe(true);
    expect(await repo.find('LOGO', id)).toEqual({ id, kind: 'LOGO', subjectId: 'r-1' });
    expect(await repo.find('PHOTO', id)).toBeNull();
    expect(await repo.liveFor('LOGO', 'r-1')).toEqual([{ id, kind: 'LOGO', subjectId: 'r-1' }]);
    await repo.markDeleted([id], NOW);
    expect(await repo.find('LOGO', id)).toBeNull();
    expect(await repo.liveFor('LOGO', 'r-1')).toEqual([]);
    // Deleted rows still count toward the limit.
    const row = await t.prisma.storedImage.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).toEqual(NOW);
  });
});
