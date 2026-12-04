import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  restaurant: null as null | Record<string, unknown>,
}));

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('lib/db')>();
  return {
    ...actual,
    db: () => ({
      restaurant: {
        findFirst: async () => state.restaurant,
      },
    }),
  };
});

vi.mock('lib/images', async () => {
  const { DEFAULT_IMAGE_URL_HOSTS, imageUrlPolicy } = await import('@mesero/contracts');
  return { imagePolicy: () => imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'test') };
});

import { notFound } from 'next/navigation';
import Page, { generateMetadata } from './page';

const listed = {
  id: 'r1',
  name: 'La Fonda',
  slug: 'la-fonda',
  townCode: 'SAN_JUAN',
  description: null,
  logoUrl: null,
  tipPolicy: 'NONE',
  tipNote: null,
};

const params = (slug: string) => Promise.resolve({ slug });

describe('/r/[slug] page', () => {
  it('calls notFound for an unlisted or unknown restaurant', async () => {
    state.restaurant = null;
    await expect(Page({ params: params('oculto') })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalled();
  });

  it('marks unknown restaurants as non-indexable', async () => {
    state.restaurant = null;
    const meta = await generateMetadata({ params: params('oculto') });
    expect(meta.robots).toEqual({ index: false });
  });

  it('renders the view for a listed restaurant and sets metadata from it', async () => {
    state.restaurant = listed;
    const meta = await generateMetadata({ params: params('la-fonda') });
    expect(meta.title).toBe('La Fonda');
    expect(String(meta.description)).toContain('San Juan');
    const element = await Page({ params: params('la-fonda') });
    expect(element).toBeTruthy();
  });
});
