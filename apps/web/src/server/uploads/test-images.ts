// Test-only: small real images made with sharp, and a fake upload file. Never imported by app code.
import sharp from 'sharp';

export function solid(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 30, b: 30 } } });
}

export const pngBytes = (width = 8, height = 8) => solid(width, height).png().toBuffer();
export const jpegBytes = (width = 8, height = 8) => solid(width, height).jpeg().toBuffer();
export const webpBytes = (width = 8, height = 8) => solid(width, height).webp().toBuffer();
export const avifBytes = (width = 8, height = 8) => solid(width, height).avif().toBuffer();

/** A File as a browser would send it; `name` and `type` are whatever the client claims. */
export function fileOf(bytes: Uint8Array | Buffer, name = 'foto.png', type = 'image/png'): File {
  return new File([new Uint8Array(bytes)], name, { type });
}
