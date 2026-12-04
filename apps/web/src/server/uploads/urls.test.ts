import { describe, expect, it } from 'vitest';
import { blobPathname, imageRouteUrl, isProtectedImageUrl, parseImageRouteUrl, visibleImageUrl } from './urls';

const ORIGIN = 'https://app.mesero.test';
const ID = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';

describe('image route URLs (T1104)', () => {
  it('builds the route URL and the private blob pathname', () => {
    expect(imageRouteUrl(`${ORIGIN}/some/path`, 'PHOTO', ID)).toBe(`${ORIGIN}/api/images/photos/${ID}`);
    expect(imageRouteUrl(ORIGIN, 'LOGO', ID)).toBe(`${ORIGIN}/api/images/logos/${ID}`);
    expect(blobPathname('PHOTO', ID)).toBe(`photos/${ID}.webp`);
    expect(blobPathname('LOGO', ID)).toBe(`logos/${ID}.webp`);
  });

  it('parses only this origin, known kinds and upload ids', () => {
    expect(parseImageRouteUrl(`${ORIGIN}/api/images/logos/${ID}`, ORIGIN)).toEqual({ kind: 'LOGO', id: ID });
    expect(parseImageRouteUrl(`https://evil.test/api/images/logos/${ID}`, ORIGIN)).toBeNull();
    expect(parseImageRouteUrl(`${ORIGIN}/api/images/files/${ID}`, ORIGIN)).toBeNull();
    expect(parseImageRouteUrl(`${ORIGIN}/api/images/logos/not-an-id`, ORIGIN)).toBeNull();
    expect(parseImageRouteUrl(`${ORIGIN}/api/images/logos/${ID}/x`, ORIGIN)).toBeNull();
    expect(parseImageRouteUrl(`${ORIGIN}/api/images/logos/${ID}?a=1`, ORIGIN)).toBeNull();
    expect(parseImageRouteUrl('not a url', ORIGIN)).toBeNull();
    expect(parseImageRouteUrl(null, ORIGIN)).toBeNull();
  });

  it('hides uploads (on any host) from signed-out visitors and keeps other images', () => {
    const upload = `${ORIGIN}/api/images/logos/${ID}`;
    const google = 'https://lh3.googleusercontent.com/a/photo';
    expect(isProtectedImageUrl(upload)).toBe(true);
    expect(isProtectedImageUrl(`https://other.test/api/images/photos/${ID}`)).toBe(true);
    expect(isProtectedImageUrl(google)).toBe(false);
    expect(visibleImageUrl(upload, false)).toBeNull();
    expect(visibleImageUrl(upload, true)).toBe(upload);
    expect(visibleImageUrl(google, false)).toBe(google);
    expect(visibleImageUrl(null, true)).toBeNull();
  });
});
