// Demo profile data (T1704), shared by setup.mjs (Core images and restaurant cuisines, marketplace rows that exist) and
// workers.mjs (the worker profile saves). Pure: no database, no network, no files. The images are placeholders drawn
// as SVG here and rendered to WebP locally by sharp (setup.mjs); nothing is downloaded.
// Image ids are derived from labels, so setup and workers.mjs agree on every URL without sharing state. A URL is
// `<web origin>/api/images/<route>/<id>` and the file is `<route>/<id>.webp` (the same layout as uploads/urls.ts).
import { createHash } from 'node:crypto';

export const WEB_ORIGIN = 'http://localhost:3000';

/** Cuisines for the demo restaurants, by name (CuisineType codes from @mesero/contracts). */
export const RESTAURANT_CUISINES = {
  'La Placita': ['CRIOLLA', 'TIPICA'],
  'Café Mallorca': ['DESAYUNOS', 'PANADERIA'],
};

/** Cuisines the demo workers know, by user number (see workers.mjs; 1 to 3 each). */
export const WORKER_CUISINES = {
  10: ['BAR', 'CRIOLLA'], // Ana
  11: ['CRIOLLA', 'PARRILLA'], // José
  12: ['ELEGANTE', 'AMERICANA'], // María
  13: ['BAR', 'ELEGANTE', 'FUSION'], // Pedro
  14: ['DESAYUNOS', 'PANADERIA'], // Sofía
  15: ['BAR', 'PARRILLA'], // Diego
};

/** Workers who start with no gallery photos: the DEMO3 Part 2 script (DEMO3.md §3 B) has Sofía add her two photos live (gallery is capped at 2). */
export const NO_GALLERY = [14];

/** The Unsplash face each worker already has (apps/web/public/demo/faces, local only); no generated photo for these. */
export const FACE_OF = { 11: 3, 12: 2, 14: 1 };

/** Initials for the generated worker photo and its gallery cards. */
export const WORKER_INITIALS = { 10: 'AR', 11: 'JM', 12: 'MS', 13: 'PC', 14: 'ST', 15: 'DV' };

/** Menu lines (dish, price in cents) for the demo restaurants, by name. */
export const MENUS = {
  'La Placita': [
    ['Lechón asado', 1450],
    ['Mofongo relleno de camarones', 1650],
    ['Arroz con gandules', 1100],
    ['Tostones con ajo', 550],
    ['Flan de coco', 600],
  ],
  'Café Mallorca': [
    ['Mallorca con mantequilla', 350],
    ['Café con leche', 300],
    ['Pan de agua con jamón', 650],
    ['Tostada de aguacate', 600],
  ],
};

/** Route segment and blob folder per kind (the same mapping as apps/web/src/server/uploads/urls.ts). */
export const ROUTE_OF = { PHOTO: 'photos', GALLERY: 'gallery', PLACE: 'places', MENU: 'menus' };

/** Pixel size of the longest side, per kind (the app's OUTPUT_SIZE_OF_KIND, rounded to what the placeholders need). */
export const PX_OF = { PHOTO: 512, GALLERY: 1024, PLACE: 1024, MENU: 1600 };

const PALETTE = ['#f4d6c3', '#cfe3d6', '#d9d4f0', '#f6e7b4', '#c9e4ea', '#f2c9d0'];

/** A lower-case v4-shaped UUID derived from a label (stable across runs; accepted by isUploadId). */
export function uploadId(label) {
  const h = createHash('sha256').update(`mesero-demo:${label}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export const blobPathname = (kind, id) => `${ROUTE_OF[kind]}/${id}.webp`;
export const imageRouteUrl = (kind, id) => `${WEB_ORIGIN}/api/images/${ROUTE_OF[kind]}/${id}`;

/** The gallery URLs (two per worker) and the generated photo URL for a worker, as workers.mjs saves them. */
export function workerImageUrls(n) {
  return {
    photoUrl: imageRouteUrl('PHOTO', uploadId(`photo:${n}`)),
    galleryUrls: [1, 2].map((i) => imageRouteUrl('GALLERY', uploadId(`gallery:${n}:${i}`))),
  };
}

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const price = (cents) => `$${(cents / 100).toFixed(2)}`;

/** A warm gradient with the restaurant's name, "Foto del local N". */
export function placeSvg(name, n) {
  const w = 1024;
  const h = 768;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f7b267"/><stop offset="1" stop-color="#c8553d"/>
  </linearGradient></defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <circle cx="${n === 1 ? 800 : 220}" cy="170" r="120" fill="#ffffff" fill-opacity="0.18"/>
  <text x="80" y="400" font-family="Georgia, serif" font-size="92" font-weight="bold" fill="#ffffff">${esc(name)}</text>
  <text x="80" y="480" font-family="Georgia, serif" font-size="44" fill="#fff7ec">Foto del local ${n}</text>
  <text x="80" y="700" font-family="Arial, sans-serif" font-size="30" fill="#fff7ec" fill-opacity="0.85">Imagen de demostración</text>
</svg>`;
}

/** A cream menu card: the restaurant's name and the dishes with their prices. */
export function menuSvg(name, items) {
  const w = 1200;
  const h = 1600;
  const rows = items
    .map(
      ([dish, cents], i) => `  <text x="120" y="${430 + i * 130}" font-family="Georgia, serif" font-size="46" fill="#1f3a5f">${esc(dish)}</text>
  <text x="1080" y="${430 + i * 130}" text-anchor="end" font-family="Arial, sans-serif" font-size="46" fill="#1f3a5f">${price(cents)}</text>
  <line x1="120" y1="${462 + i * 130}" x2="1080" y2="${462 + i * 130}" stroke="#d9c9ad" stroke-width="2" stroke-dasharray="4 8"/>`,
    )
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="#fbf6ec"/>
  <rect x="40" y="40" width="${w - 80}" height="${h - 80}" fill="none" stroke="#d9c9ad" stroke-width="4"/>
  <text x="600" y="190" text-anchor="middle" font-family="Georgia, serif" font-size="84" font-weight="bold" fill="#1f3a5f">${esc(name)}</text>
  <text x="600" y="270" text-anchor="middle" font-family="Arial, sans-serif" font-size="48" fill="#8a7a63">Menú</text>
${rows}
  <text x="600" y="1500" text-anchor="middle" font-family="Arial, sans-serif" font-size="30" fill="#8a7a63">Precios en dólares · imagen de demostración</text>
</svg>`;
}

/** A soft colored card with the worker's initials (photo or gallery card). */
export function workerSvg(initials, n, size) {
  const color = PALETTE[n % PALETTE.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${color}"/>
  <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif" font-size="${Math.round(size * 0.36)}" font-weight="bold" fill="#5a4636">${esc(initials)}</text>
</svg>`;
}

/**
 * Every image the demo needs, with its row and file (no rendering here). `restaurants`: `{ name, id, ownerId }` for
 * each restaurant that exists; `workers`: `{ n, hasFace }` for each demo worker (no generated photo when a real face
 * exists). Each item: { kind, id, label, subjectId, uploadedBy, pathname, url, px, svg }.
 */
export function planImages({ restaurants, workers }) {
  const out = [];
  const add = (kind, label, subjectId, uploadedBy, svg) => {
    const id = uploadId(label);
    out.push({ kind, id, label, subjectId, uploadedBy, pathname: blobPathname(kind, id), url: imageRouteUrl(kind, id), px: PX_OF[kind], svg });
  };
  for (const r of restaurants) {
    add('PLACE', `place:${r.id}:1`, r.id, r.ownerId, placeSvg(r.name, 1));
    add('PLACE', `place:${r.id}:2`, r.id, r.ownerId, placeSvg(r.name, 2));
    add('MENU', `menu:${r.id}`, r.id, r.ownerId, menuSvg(r.name, MENUS[r.name] ?? []));
  }
  for (const w of workers) {
    const initials = WORKER_INITIALS[w.n];
    if (!w.hasFace) add('PHOTO', `photo:${w.n}`, w.userId, w.userId, workerSvg(initials, w.n, PX_OF.PHOTO));
    if (NO_GALLERY.includes(w.n)) continue;
    add('GALLERY', `gallery:${w.n}:1`, w.userId, w.userId, workerSvg(initials, w.n + 1, PX_OF.GALLERY));
    add('GALLERY', `gallery:${w.n}:2`, w.userId, w.userId, workerSvg(initials, w.n + 2, PX_OF.GALLERY));
  }
  return out;
}

/** Renders one placeholder to WebP with the given sharp module (in memory; the caller decides whether to write). */
export async function renderWebp(sharp, svg, px) {
  return sharp(Buffer.from(svg), { density: 72 }).resize({ width: px, height: px, fit: 'inside' }).webp({ quality: 82 }).toBuffer();
}
