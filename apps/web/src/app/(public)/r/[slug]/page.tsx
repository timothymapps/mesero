import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { townName } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { RestaurantPublicView } from 'components/public/RestaurantPublicView';
import { db } from 'lib/db';
import { imagePolicy } from 'lib/images';
import { getSession } from 'lib/session';
import { getPublicRestaurantBySlug } from '../../../../server/public/restaurants';
import { visibleImageUrl, visibleImageUrls } from '../../../../server/uploads/urls';

type RestaurantPageProps = { params: Promise<{ slug: string }> };

const loadRestaurant = cache((slug: string) => getPublicRestaurantBySlug(db(), slug, imagePolicy()));

export async function generateMetadata({ params }: RestaurantPageProps): Promise<Metadata> {
  const { slug } = await params;
  const restaurant = await loadRestaurant(slug);
  if (!restaurant) {
    return { title: esPR.publicRestaurant.notFoundTitle, robots: { index: false } };
  }
  const town = townName(restaurant.townCode) ?? restaurant.townCode;
  return {
    title: restaurant.name,
    description: `${restaurant.name}. ${esPR.publicRestaurant.locatedIn} ${town}.`,
  };
}

export default async function RestaurantPage({ params }: RestaurantPageProps) {
  const { slug } = await params;
  const [restaurant, user] = await Promise.all([loadRestaurant(slug), getSession()]);
  if (!restaurant) notFound();
  // An uploaded logo is served to signed-in users only: signed-out visitors see initials, and never get the URL (T1104).
  // The photos of the place and the menu (T1701) follow the same rule.
  const signedIn = Boolean(user);
  const visible = {
    ...restaurant,
    logoUrl: visibleImageUrl(restaurant.logoUrl, signedIn),
    placePhotoUrls: visibleImageUrls(restaurant.placePhotoUrls, signedIn),
    menuUrl: visibleImageUrl(restaurant.menuUrl, signedIn),
  };
  return <RestaurantPublicView restaurant={visible} />;
}
