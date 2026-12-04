#!/usr/bin/env node
// Builds the homepage hero images (T1201) from the full illustration: AVIF + WebP at 640 / 960 / 1600 px wide
// (capped at the source width, never upscaled) into apps/web/public/brand/. The outputs are committed; rerun this
// only when the art changes:
//
//   node scripts/brand/hero-images.mjs ["path/to/Warm Puerto Rican Bistro Prep.png"]
//
// The default source is apps/web/design-src/ (a local, uncommitted copy of the design drop).
import { mkdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
// sharp is a dependency of apps/web, so resolve it from there.
const require = createRequire(path.join(root, 'apps/web/package.json'));
const sharp = require('sharp');

const source = path.resolve(process.argv[2] ?? path.join(root, 'apps/web/design-src/Warm Puerto Rican Bistro Prep.png'));
const outDir = path.join(root, 'apps/web/public/brand');
const WIDTHS = [640, 960, 1600];
const FORMATS = [
  ['avif', (img) => img.avif({ quality: 50, effort: 6 })],
  ['webp', (img) => img.webp({ quality: 72, effort: 6 })],
];

const meta = await sharp(source).metadata();
await mkdir(outDir, { recursive: true });

let total = 0;
const seen = new Set();
for (const wanted of WIDTHS) {
  const width = Math.min(wanted, meta.width);
  if (seen.has(width)) continue;
  seen.add(width);
  const height = Math.round((meta.height * width) / meta.width);
  for (const [ext, encode] of FORMATS) {
    const file = path.join(outDir, `hero-${width}.${ext}`);
    await encode(sharp(source).resize({ width, withoutEnlargement: true })).toFile(file);
    const { size } = await stat(file);
    total += size;
    console.log(`${path.relative(root, file)}  ${width}x${height}  ${(size / 1024).toFixed(1)} KiB`);
  }
}
console.log(`total ${(total / 1024).toFixed(1)} KiB`);
