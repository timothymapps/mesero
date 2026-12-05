// @vitest-environment jsdom
// Matrix row E35 (T1104): an owner uploads a logo; signed-in workers see it on the gig board, signed-out visitors see
// initials (and never get the image URL). Runs the real upload flow (magic bytes, re-encode, private store, stored
// route URL) against a fake Blob store and in-memory records, then the gig card and the image route.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { PostingDto } from '@mesero/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryBlobStore } from '../../server/uploads/blob';
import { memoryImageRepo } from '../../server/uploads/repo';
import { serveImage, uploadImage, type AccessDeps } from '../../server/uploads/service';
import { fileOf, pngBytes } from '../../server/uploads/test-images';
import { GigCard } from './GigCard';

const ORIGIN = 'https://app.mesero.test';
const RESTAURANT = 'r-fonda';

const gigWithLogo = (logoUrl: string | null): PostingDto => ({
  id: 'gig-1',
  restaurant: { id: RESTAURANT, name: 'La Fonda', slug: 'la-fonda', townCode: 'SAN_JUAN', logoUrl, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null, cuisineTypes: [] },
  positionCode: 'SERVER',
  startAt: '2027-03-05T17:00:00.000Z',
  endAt: '2027-03-05T21:00:00.000Z',
  hourlyRateCents: 1500,
  estimatedPayCents: 6000,
  tipPolicy: 'POOLED',
  tipNote: null,
  note: null,
  status: 'OPEN',
});

// A worker with no restaurant of their own: logos need no relationship.
const access: AccessDeps = { managedRestaurants: async () => [], workerVisibleTo: async () => false };

describe('E35 owner uploads a logo', () => {
  afterEach(() => cleanup());

  it('E35 owner uploads a logo; signed-in workers see it on the gig board, signed-out visitors see initials', async () => {
    const repo = memoryImageRepo();
    const blob = memoryBlobStore();
    let saved: string | null = null;
    const uploaded = await uploadImage(
      { repo, blob, origin: ORIGIN, now: () => new Date() },
      {
        kind: 'LOGO',
        subjectId: RESTAURANT,
        userId: 'owner-carmen',
        file: fileOf(await pngBytes(600, 600), 'logo.png'),
        save: async (url) => {
          saved = url;
          return { ok: true };
        },
      },
    );
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    expect(saved).toBe(uploaded.url);
    expect(uploaded.url.startsWith(`${ORIGIN}/api/images/logos/`)).toBe(true);
    const id = uploaded.url.split('/').pop()!;

    // Signed-in worker: the gig card shows the logo, and the image route serves it.
    const { unmount } = render(<GigCard gig={gigWithLogo(uploaded.url)} signedIn />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveAttribute('src', uploaded.url);
    unmount();
    const served = await serveImage({ repo, blob, access }, { id: 'worker-sofia' }, 'logos', id);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/webp');

    // Signed-out visitor: initials, no <img>, the URL is not in the page; the route answers 404.
    const { container } = render(<GigCard gig={gigWithLogo(uploaded.url)} signedIn={false} />);
    expect(screen.getByRole('img', { name: 'La Fonda' })).toHaveTextContent('LF');
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('/api/images/');
    expect((await serveImage({ repo, blob, access }, null, 'logos', id)).status).toBe(404);
  });
});
