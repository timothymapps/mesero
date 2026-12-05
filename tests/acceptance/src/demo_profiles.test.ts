// T1704: the demo's cuisines and placeholder photos (scripts/demo/profiles.mjs, setup.mjs). Pure checks only, plus the
// setup dry run and its database guard as a child process. Nothing connects to a database and nothing is written.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Image {
  kind: string;
  id: string;
  label: string;
  subjectId: string;
  uploadedBy: string;
  pathname: string;
  url: string;
  px: number;
  svg: string;
}
interface ProfilesModule {
  WORKER_CUISINES: Record<string, string[]>;
  RESTAURANT_CUISINES: Record<string, string[]>;
  uploadId(label: string): string;
  planImages(input: { restaurants: { name: string; id: string; ownerId: string }[]; workers: { n: number; userId: string; hasFace: boolean }[] }): Image[];
  workerImageUrls(n: number): { photoUrl: string; galleryUrls: string[] };
}
interface SetupModule {
  assertLocalDemoServer(url: string): string;
}

const root = fileURLToPath(new URL('../../../', import.meta.url));
const load = async <T>(rel: string): Promise<T> => (await import(pathToFileURL(root + rel).href)) as T;

// The enum the cuisines must come from (packages/contracts/src/enums.ts), read as text: the acceptance package does not
// depend on @mesero/contracts.
const cuisineCodes = (() => {
  const src = readFileSync(root + 'packages/contracts/src/enums.ts', 'utf8');
  const block = src.match(/CuisineType = z\.enum\(\[([\s\S]*?)\]\)/);
  if (!block) throw new Error('CuisineType enum not found');
  return [...block[1]!.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]!);
})();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RESTAURANT = { name: 'La Placita', id: '00000000-0000-4000-8000-000000000100', ownerId: '00000000-0000-4000-8000-000000000002' };
const WORKER = { n: 10, userId: '00000000-0000-4000-8000-000000000010', hasFace: false };

describe('demo profiles: cuisines', () => {
  it('uses only CuisineType codes, 1 to 3 per worker and 1 to 5 per restaurant', async () => {
    const m = await load<ProfilesModule>('scripts/demo/profiles.mjs');
    for (const list of Object.values(m.WORKER_CUISINES)) {
      expect(list.length).toBeGreaterThanOrEqual(1);
      expect(list.length).toBeLessThanOrEqual(3);
      for (const code of list) expect(cuisineCodes).toContain(code);
    }
    for (const list of Object.values(m.RESTAURANT_CUISINES)) {
      expect(list.length).toBeGreaterThanOrEqual(1);
      expect(list.length).toBeLessThanOrEqual(5);
      for (const code of list) expect(cuisineCodes).toContain(code);
    }
  });
});

describe('demo profiles: placeholder images', () => {
  it('derives upload ids that the image route accepts, stable per label and distinct across labels', async () => {
    const m = await load<ProfilesModule>('scripts/demo/profiles.mjs');
    const a = m.uploadId('gallery:10:1');
    expect(a).toMatch(UUID);
    expect(a[14]).toBe('4');
    expect(m.uploadId('gallery:10:1')).toBe(a);
    expect(m.uploadId('gallery:10:2')).not.toBe(a);
  });

  it('gives each restaurant two place photos and a menu, and each worker two gallery photos (a generated photo only without a face)', async () => {
    const m = await load<ProfilesModule>('scripts/demo/profiles.mjs');
    const withFace = m.planImages({ restaurants: [RESTAURANT], workers: [{ ...WORKER, hasFace: true }] });
    const noFace = m.planImages({ restaurants: [RESTAURANT], workers: [{ ...WORKER, hasFace: false }] });
    const count = (list: Image[], kind: string) => list.filter((i) => i.kind === kind).length;
    expect(count(withFace, 'PLACE')).toBe(2);
    expect(count(withFace, 'MENU')).toBe(1);
    expect(count(withFace, 'GALLERY')).toBe(2);
    expect(count(withFace, 'PHOTO')).toBe(0);
    expect(count(noFace, 'PHOTO')).toBe(1);
    // Every row points at a file of its own kind, under the route the app serves.
    for (const img of noFace) {
      expect(img.url).toMatch(/^http:\/\/localhost:3000\/api\/images\/(photos|gallery|places|menus)\/[0-9a-f-]{36}$/);
      expect(img.pathname).toBe(`${img.url.split('/api/images/')[1]}.webp`);
      expect(img.svg.startsWith('<svg')).toBe(true);
    }
  });

  it('starts Sofía with no gallery (the DEMO4 script adds her two photos live)', async () => {
    const m = await load<ProfilesModule>('scripts/demo/profiles.mjs');
    const planned = m.planImages({ restaurants: [], workers: [{ n: 14, userId: 'u14', hasFace: true }] });
    expect(planned.filter((i) => i.kind === 'GALLERY')).toHaveLength(0);
  });

  it('keeps the workerImageUrls that workers.mjs saves in line with the plan', async () => {
    const m = await load<ProfilesModule>('scripts/demo/profiles.mjs');
    const urls = m.workerImageUrls(10);
    const planned = m.planImages({ restaurants: [], workers: [{ ...WORKER, hasFace: false }] });
    expect(urls.photoUrl).toBe(planned.find((i) => i.kind === 'PHOTO')!.url);
    expect(urls.galleryUrls).toEqual(planned.filter((i) => i.kind === 'GALLERY').map((i) => i.url));
  });

  it('escapes restaurant names in the drawn SVG', async () => {
    const m = await load<ProfilesModule>('scripts/demo/profiles.mjs');
    const [place] = m.planImages({ restaurants: [{ ...RESTAURANT, name: 'Tom & <Jerry>' }], workers: [] });
    expect(place!.svg).toContain('Tom &amp; &lt;Jerry&gt;');
    expect(place!.svg).not.toContain('<Jerry>');
  });
});

describe('demo setup: database guard and dry run', () => {
  it('accepts a postgres URL on localhost or 127.0.0.1 and refuses anything else without echoing it', async () => {
    const s = await load<SetupModule>('scripts/demo/setup.mjs');
    expect(s.assertLocalDemoServer('postgresql://postgres@localhost:54329')).toBe('localhost');
    expect(s.assertLocalDemoServer('postgres://postgres:pw@127.0.0.1:5432/')).toBe('127.0.0.1');
    const bad = [
      'postgresql://postgres:hunter2@db.example.com:5432',
      'postgresql://postgres@localhost:54329/mesero_demo',
      'postgresql://postgres@localhost:54329?host=db.example.com',
      'mysql://postgres@localhost:3306',
      'not a url',
    ];
    for (const url of bad) {
      expect(() => s.assertLocalDemoServer(url)).toThrow(/refusing to run/);
    }
    try {
      s.assertLocalDemoServer('postgresql://postgres:hunter2@db.example.com:5432');
    } catch (e) {
      expect(String((e as Error).message)).not.toMatch(/hunter2|db\.example/);
    }
  });

  it('setup --dry-run lists the plan and exits 0; with a non-local DEMO_PG it refuses and exits 1', () => {
    const script = fileURLToPath(new URL('../../../scripts/demo/setup.mjs', import.meta.url));
    const ok = spawnSync(process.execPath, [script, '--dry-run'], {
      env: { ...process.env, DEMO_PG: 'postgresql://postgres@localhost:54329' },
      encoding: 'utf8',
    });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('nothing is written');
    expect(ok.stdout).toMatch(/image files under \.demo\/blobs\/ \(\d+,/);

    const refused = spawnSync(process.execPath, [script, '--dry-run'], {
      env: { ...process.env, DEMO_PG: 'postgresql://postgres:hunter2@db.example.com:5432' },
      encoding: 'utf8',
    });
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('refusing to run');
    expect(refused.stdout + refused.stderr).not.toMatch(/hunter2|db\.example/);
  });
});
