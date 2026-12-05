// T1701: list changes for the gallery, the photos of the place and the menu. Limits are enforced here.
import { describe, expect, it } from 'vitest';
import { addToList, parseUrl, parseUrlList, removeFromList, reorderList } from './lists';
import { uploadIdsOf, visibleImageUrls } from './urls';

const A = 'https://app.mesero.test/api/images/gallery/00000000-0000-4000-8000-000000000001';
const B = 'https://app.mesero.test/api/images/gallery/00000000-0000-4000-8000-000000000002';
const C = 'https://app.mesero.test/api/images/gallery/00000000-0000-4000-8000-000000000003';

describe('addToList', () => {
  it('adds at the end up to the limit, then refuses with LIMIT_REACHED', () => {
    expect(addToList([], A, 2)).toEqual({ ok: true, urls: [A] });
    expect(addToList([A], B, 2)).toEqual({ ok: true, urls: [A, B] });
    expect(addToList([A, B], C, 2)).toEqual({ ok: false, code: 'LIMIT_REACHED' });
    expect(addToList([A], B, 1)).toEqual({ ok: false, code: 'LIMIT_REACHED' });
  });

  it('replaces in place when asked, even when full; NOT_FOUND when the replaced image is not there', () => {
    expect(addToList([A, B], C, 2, A)).toEqual({ ok: true, urls: [C, B] });
    expect(addToList([A], C, 1, A)).toEqual({ ok: true, urls: [C] });
    expect(addToList([A, B], C, 2, C)).toEqual({ ok: false, code: 'NOT_FOUND' });
  });
});

describe('removeFromList / reorderList', () => {
  it('removes one image; NOT_FOUND when absent', () => {
    expect(removeFromList([A, B], A)).toEqual({ ok: true, urls: [B] });
    expect(removeFromList([B], A)).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('reorders only to a permutation of the current images', () => {
    expect(reorderList([A, B], [B, A])).toEqual({ ok: true, urls: [B, A] });
    expect(reorderList([A, B], [B])).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(reorderList([A, B], [B, B])).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(reorderList([A, B], [B, C])).toEqual({ ok: false, code: 'INVALID_INPUT' });
  });
});

describe('client input', () => {
  it('parseUrlList takes at most `max` non-empty strings', () => {
    expect(parseUrlList([A, B], 2)).toEqual([A, B]);
    expect(parseUrlList([A, B, C], 2)).toBeNull();
    expect(parseUrlList([A, 3], 2)).toBeNull();
    expect(parseUrlList('x', 2)).toBeNull();
    expect(parseUrl('')).toBeNull();
    expect(parseUrl('x'.repeat(2049))).toBeNull();
    expect(parseUrl(A)).toBe(A);
  });
});

describe('urls helpers (T1701)', () => {
  it('uploadIdsOf returns the upload ids of one kind on this origin only', () => {
    const place = 'https://app.mesero.test/api/images/places/00000000-0000-4000-8000-000000000009';
    const foreign = 'https://elsewhere.test/api/images/gallery/00000000-0000-4000-8000-000000000004';
    expect(uploadIdsOf([A, place, foreign, 'https://lh3.googleusercontent.com/a', null, B], 'GALLERY', 'https://app.mesero.test')).toEqual([
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ]);
  });

  it('visibleImageUrls drops uploads for signed-out visitors and keeps them for signed-in users', () => {
    const google = 'https://lh3.googleusercontent.com/a';
    expect(visibleImageUrls([A, google], false)).toEqual([google]);
    expect(visibleImageUrls([A, google], true)).toEqual([A, google]);
    expect(visibleImageUrls(undefined, true)).toEqual([]);
  });
});
