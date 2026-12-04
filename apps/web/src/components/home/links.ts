// Destinations and anchors of the homepage story (T1201). Every href is an existing public route; HomeStory.test.tsx
// checks each against the app directory.

export const HOME_LINKS = {
  signIn: '/login',
  gigs: '/gigs',
  about: '/about',
} as const;

/** Section anchors, in reading order. */
export const HOME_SECTIONS = ['inicio', 'que-es', 'como-funciona', 'funciones', 'propinas'] as const;
export type HomeSectionId = (typeof HOME_SECTIONS)[number];

/**
 * Shared section classes. The scroll margin keeps an anchored heading clear of the header if it becomes sticky
 * (T1202); 5rem covers the current 4.5rem header.
 */
export const SECTION_CLASS = 'scroll-mt-20';
