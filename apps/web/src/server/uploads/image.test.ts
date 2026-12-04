import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { checkUpload, MAX_UPLOAD_BYTES, reencodeToWebp, sniffImageType } from './image';
import { avifBytes, fileOf, jpegBytes, pngBytes, solid, webpBytes } from './test-images';

describe('upload checks (T1104)', () => {
  it('detects JPEG, PNG, WebP and AVIF by magic bytes', async () => {
    expect(sniffImageType(await jpegBytes())).toBe('jpeg');
    expect(sniffImageType(await pngBytes())).toBe('png');
    expect(sniffImageType(await webpBytes())).toBe('webp');
    expect(sniffImageType(await avifBytes())).toBe('avif');
  });

  it('refuses SVG, GIF, HTML and empty input whatever the name or MIME type says', async () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(sniffImageType(enc('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImageType(enc('GIF89a....'))).toBeNull();
    expect(sniffImageType(enc('<html><script>alert(1)</script>'))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
    expect(await checkUpload(fileOf(enc('<svg/>'), 'logo.png', 'image/png'))).toEqual({ ok: false, code: 'BAD_TYPE' });
  });

  it('checks the size before reading, and requires a file', async () => {
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(await pngBytes());
    expect(await checkUpload(fileOf(big))).toEqual({ ok: false, code: 'TOO_LARGE' });
    expect(await checkUpload(null)).toEqual({ ok: false, code: 'NO_FILE' });
    expect(await checkUpload('photo.png')).toEqual({ ok: false, code: 'NO_FILE' });
    expect(await checkUpload(fileOf(new Uint8Array()))).toEqual({ ok: false, code: 'NO_FILE' });
    const ok = await checkUpload(fileOf(await jpegBytes(), 'x.bin', 'application/octet-stream'));
    expect(ok).toMatchObject({ ok: true, type: 'jpeg' });
  });

  it('re-encodes to WebP of at most 512 px and drops metadata', async () => {
    const withExif = await solid(1200, 800)
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-and-camera' } } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();

    const out = await reencodeToWebp(withExif);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(341);
    expect(meta.exif).toBeUndefined();
    expect(out.includes(Buffer.from('secret-gps-and-camera'))).toBe(false);

    const small = await sharp(await reencodeToWebp(await pngBytes(40, 20))).metadata();
    expect([small.width, small.height]).toEqual([40, 20]); // never enlarged
  });

  it('throws on bytes that only look like an image', async () => {
    const fake = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('not really')]);
    await expect(reencodeToWebp(fake)).rejects.toThrow();
  });
});
