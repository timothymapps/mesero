// Local demo (optional, after run.mjs is up): `node scripts/demo/workers.mjs`
// Gives the seeded workers gig profiles and shares weekend-evening availability with La Placita, through the same
// service APIs the web app calls (marketplace PUT /profile/me, calendar PUT /availability/me and
// PUT /availability/shares/:restaurantId), so "Cubrir turnos" has people to suggest. Calendar's
// calendar.availability.updated event carries the shared windows to marketplace. Idempotent (PUTs).
// Sofía (…0014) keeps the profile made in the UI; it is saved back as it is (with her photo when present), and her
// availability is shared.
// Every PUT makes marketplace emit marketplace.profile.updated, which gives Core its worker_profile_ref row (T1208,
// sidebar worker links). Re-run this after upgrading an older demo database so every demo profile has a row.
// Photos: apps/web/public/demo/faces/*.avif (Unsplash, local only, git-excluded via .git/info/exclude) when present;
// otherwise a generated placeholder (profiles.mjs). Each profile also gets its cuisines and two gallery photos (T1704).
// The images are the ones setup.mjs writes; run setup first.
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WORKER_CUISINES, workerImageUrls } from './profiles.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const s = JSON.parse(readFileSync(join(root, '.demo/secrets.json'), 'utf8'));
const { signServiceToken } = await import(pathToFileURL(join(root, 'packages/service-auth/src/token.ts')).href);

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LA_PLACITA = id(100);
const TZ = 'America/Puerto_Rico';

const face = (n) => (existsSync(join(root, `apps/web/public/demo/faces/face-${n}.avif`)) ? `http://localhost:3000/demo/faces/face-${n}.avif` : null);
// preferredDays uses the same numbering (0 = Monday): [5, 6] is Saturday and Sunday.
const base = { photoUrl: null, preferredDays: [5, 6], preferredBands: ['DINNER', 'LATE'], minShiftMinutes: null, maxShiftMinutes: null, discoverable: true };
const workers = [
  { n: 10, firstName: 'Ana', lastInitial: 'R', bio: 'Mesera y bartender. Rápida en servicio de barra los fines de semana.', positions: ['SERVER', 'BARTENDER'], townCodes: ['SAN_JUAN', 'CAROLINA'], maxHoursPerWeek: 40, minHourlyCents: 1300 },
  { n: 11, firstName: 'José', lastInitial: 'M', bio: 'Bartender y cocinero de línea. Mixología y cocina criolla.', photoUrl: face(3), positions: ['BARTENDER', 'COOK'], townCodes: ['SAN_JUAN', 'GUAYNABO', 'BAYAMON'], maxHoursPerWeek: 35, minHourlyCents: 1400 },
  { n: 12, firstName: 'María', lastInitial: 'S', bio: 'Anfitriona y mesera con experiencia en hoteles del Condado.', photoUrl: face(2), positions: ['SERVER', 'HOST', 'BARTENDER'], townCodes: ['SAN_JUAN'], maxHoursPerWeek: 30, minHourlyCents: 1200 },
  { n: 13, firstName: 'Pedro', lastInitial: 'C', bio: 'Bartender de coctelería de autor. Solo turnos de noche.', positions: ['BARTENDER', 'BUSSER'], townCodes: ['SAN_JUAN', 'CAROLINA'], maxHoursPerWeek: 25, minHourlyCents: 1800 },
  { n: 15, firstName: 'Diego', lastInitial: 'V', bio: 'Bartender y ayudante. Disponible para eventos y noches de alto volumen.', positions: ['BARTENDER', 'BUSSER'], townCodes: [], maxHoursPerWeek: 40, minHourlyCents: null },
];
const sharers = [...workers.map((w) => w.n), 14];

async function call(service, port, userId, scope, method, path, body) {
  const token = await signServiceToken({ privateKeyPem: s.keys.web.priv, iss: 'web', aud: service, sub: userId, scope: [scope], ttlSeconds: 60 });
  const res = await fetch(`http://localhost:${port}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status >= 300) throw new Error(`${service} ${method} ${path} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

for (const { n, ...profile } of workers) {
  const images = workerImageUrls(n);
  await call('marketplace', 3004, id(n), 'profile:write', 'PUT', '/profile/me', {
    ...base,
    ...profile,
    photoUrl: profile.photoUrl ?? images.photoUrl,
    galleryUrls: images.galleryUrls,
    cuisineTypes: WORKER_CUISINES[n],
  });
  console.log(`profile   ${profile.firstName}`);
}
// Sofía: keep her UI-made profile (if she made one) and save it back whole (PUT replaces the profile). Her real face
// stays when the demo face exists; otherwise her stored photo, or a generated one. Her cuisines and gallery are the demo
// ones unless she has her own.
const sofia = await call('marketplace', 3004, id(14), 'profile:read', 'GET', '/profile/me').catch(() => null);
if (sofia) {
  const keys = ['firstName', 'lastInitial', 'bio', 'positions', 'townCodes', 'preferredDays', 'preferredBands', 'maxHoursPerWeek', 'minHourlyCents', 'minShiftMinutes', 'maxShiftMinutes', 'discoverable'];
  const p = sofia.data ?? sofia;
  const photo = { photoUrl: face(1) ?? p.photoUrl ?? workerImageUrls(14).photoUrl };
  const cuisines = { cuisineTypes: p.cuisineTypes?.length ? p.cuisineTypes : WORKER_CUISINES[14] };
  const gallery = { galleryUrls: p.galleryUrls ?? [] }; // none seeded for her: DEMO3.md §3 B adds them live
  await call('marketplace', 3004, id(14), 'profile:write', 'PUT', '/profile/me', { ...Object.fromEntries(keys.map((k) => [k, p[k]])), ...photo, ...cuisines, ...gallery });
  console.log(`profile   Sofía${face(1) ? ' (photo)' : ''}`);
}
// Saturday and Sunday, 4 PM to midnight (Puerto Rico time). Weekday numbers are Calendar's: 0 = Monday … 6 = Sunday,
// so [5, 6] is Saturday and Sunday.
const rules = [5, 6].map((weekday) => ({ kind: 'WEEKLY', weekday, startMinute: 16 * 60, endMinute: 1440, timezone: TZ }));
for (const n of sharers) {
  await call('calendar', 3003, id(n), 'availability:write', 'PUT', '/availability/me', { rules });
  await call('calendar', 3003, id(n), 'availability:write', 'PUT', `/availability/shares/${LA_PLACITA}`);
  console.log(`available ${id(n).slice(-2)} → La Placita`);
}
console.log('Done. Calendar sends the shared windows to marketplace within a few seconds.');
