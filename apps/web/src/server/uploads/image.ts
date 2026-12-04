// Upload checks and re-encoding (T1104). The type is decided by the file's first bytes, never by its name or the
// browser's MIME type. Every accepted image is decoded and re-encoded to WebP (at most 512 px on each side), which drops
// EXIF/GPS and any other metadata and anything that is not pixels.
import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const OUTPUT_SIZE_PX = 512;
/** Decoding cap: refuses "pixel bombs" (tiny files that expand to huge bitmaps). 40 MP covers any phone camera. */
const MAX_INPUT_PIXELS = 40_000_000;

export type ImageType = 'jpeg' | 'png' | 'webp' | 'avif';

const startsWith = (b: Uint8Array, bytes: readonly number[], offset = 0) =>
  b.length >= offset + bytes.length && bytes.every((v, i) => b[offset + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** JPEG, PNG, WebP or AVIF by magic bytes; null for anything else (SVG, GIF, HEIC, HTML, ...). */
export function sniffImageType(b: Uint8Array): ImageType | null {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8)) return 'webp';
  // ISO-BMFF: [size]['ftyp'][major brand]; AVIF uses 'avif' (still) or 'avis' (sequence).
  if (startsWith(b, ascii('ftyp'), 4) && (startsWith(b, ascii('avif'), 8) || startsWith(b, ascii('avis'), 8))) return 'avif';
  return null;
}

export type CheckResult = { ok: true; bytes: Uint8Array; type: ImageType } | { ok: false; code: 'NO_FILE' | 'TOO_LARGE' | 'BAD_TYPE' };

/** Reads an uploaded file after checking its size, and its type by magic bytes. */
export async function checkUpload(file: unknown): Promise<CheckResult> {
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, code: 'NO_FILE' };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, code: 'TOO_LARGE' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, code: 'TOO_LARGE' };
  const type = sniffImageType(bytes);
  if (!type) return { ok: false, code: 'BAD_TYPE' };
  return { ok: true, bytes, type };
}

/**
 * Decodes and re-encodes to WebP, at most 512 x 512 (aspect kept, never enlarged), honouring the EXIF orientation
 * before the metadata is dropped. Throws when the bytes do not decode (a file that only looks like an image).
 */
export async function reencodeToWebp(bytes: Uint8Array): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error', animated: false })
    .rotate()
    .resize(OUTPUT_SIZE_PX, OUTPUT_SIZE_PX, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}
