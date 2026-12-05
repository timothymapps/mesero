import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  restaurant: null as null | Record<string, unknown>,
  session: null as null | { id: string },
}));

vi.mock('lib/session', () => ({ getSession: async () => state.session }));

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
  return { imagePolicy: () => imageUrlPolicy([...DEFAULT_IMAGE_URL_HOSTS, 'app.mesero.test'], 'test') };
});

import { renderToStaticMarkup } from 'react-dom/server';
import { notFound } from 'next/navigation';
import Page, { generateMetadata } from './page';

const UPLOADED_LOGO = 'https://app.mesero.test/api/images/logos/3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';

const listed = {
  id: 'r1',
  name: 'La Fonda',
  slug: 'la-fonda',
  townCode: 'SAN_JUAN',
  description: null,
  logoUrl: null,
  tipPolicy: 'NONE',
  tipNote: null,
  cuisineTypes: [],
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

  it('an uploaded logo (T1104): initials and no image URL for signed-out visitors, the logo for signed-in users', async () => {
    state.restaurant = { ...listed, logoUrl: UPLOADED_LOGO };
    state.session = null;
    const signedOut = renderToStaticMarkup(await Page({ params: params('la-fonda') }));
    expect(signedOut).not.toContain('/api/images/');
    expect(signedOut).not.toContain('<img');

    state.session = { id: 'u1' };
    const signedIn = renderToStaticMarkup(await Page({ params: params('la-fonda') }));
    expect(signedIn).toContain(`src="${UPLOADED_LOGO}"`);
    state.session = null;
  });

  it('E35/E41: photos of the place, "Ver menú" and every cuisine chip inline; signed out, no upload URL is rendered', async () => {
    const PLACE = 'https://app.mesero.test/api/images/places/3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
    const MENU = 'https://app.mesero.test/api/images/menus/3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
    state.restaurant = { ...listed, logoUrl: UPLOADED_LOGO, placePhotoUrls: [PLACE], menuUrl: MENU, cuisineTypes: ['CRIOLLA', 'MARISCOS', 'BAR'] };
    state.session = null;
    const signedOut = renderToStaticMarkup(await Page({ params: params('la-fonda') }));
    expect(signedOut).not.toContain('/api/images/');
    expect(signedOut).not.toContain('Ver menú');
    expect(signedOut).toContain('Bar y coctelería');

    state.session = { id: 'u1' };
    const signedIn = renderToStaticMarkup(await Page({ params: params('la-fonda') }));
    expect(signedIn).toContain(`src="${PLACE}"`);
    expect(signedIn).toContain('Foto 1 del lugar, La Fonda');
    expect(signedIn).toContain('Ver menú');
    // The menu image itself loads only when "Ver menú" is opened.
    expect(signedIn).not.toContain(`src="${MENU}"`);
    expect(signedIn).toContain('Mariscos');
    state.session = null;
  });
});
