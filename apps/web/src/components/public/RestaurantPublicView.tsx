import { townName, type TipPolicy } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { CuisineChips } from 'components/common/CuisineChips';
import { MenuButton } from 'components/common/MenuButton';
import { PhotoCarousel } from 'components/common/PhotoCarousel';
import { restaurantPhotos } from 'components/common/ProfileDetails';
import type { PublicRestaurant } from '../../server/public/restaurants';

const TIP_COPY: Record<TipPolicy, { name: string; body: string }> = {
  POOLED: esPR.home.tipPolicies.pozoComun,
  INDIVIDUAL: esPR.home.tipPolicies.individuales,
  NONE: esPR.home.tipPolicies.sinPropinas,
};

type RestaurantPublicViewProps = {
  restaurant: PublicRestaurant;
};

/**
 * Presentational only: reads the known public fields and nothing else. The page passes image URLs already filtered
 * for the viewer (signed-out visitors get no upload URLs). T1702 adds the photos of the place, "Ver menú" and every
 * cuisine chip inline.
 */
export function RestaurantPublicView({ restaurant }: RestaurantPublicViewProps) {
  const town = townName(restaurant.townCode) ?? restaurant.townCode;
  const tip = TIP_COPY[restaurant.tipPolicy];
  const note = restaurant.tipNote?.trim() ?? '';
  const copy = esPR.publicRestaurant;
  // The logo is already in the header: the carousel holds only the photos of the place.
  const placePhotos = restaurantPhotos(restaurant.name, null, restaurant.placePhotoUrls);
  const menuUrl = restaurant.menuUrl ?? null;

  return (
    <article className="mx-auto max-w-3xl space-y-8 px-4 py-10">
      <header className="flex items-center gap-4">
        <Avatar src={restaurant.logoUrl} name={restaurant.name} shape="square" size={64} />
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{restaurant.name}</h1>
          <p className="text-sm text-gray-600">
            {copy.locatedIn} {town}
          </p>
        </div>
      </header>

      <CuisineChips cuisineTypes={restaurant.cuisineTypes} limit={Infinity} />

      {restaurant.description ? <p className="text-gray-800">{restaurant.description}</p> : null}

      {placePhotos.length > 0 || menuUrl ? (
        <section aria-labelledby="public-photos-title" className="flex flex-col gap-3">
          <h2 id="public-photos-title" className="text-lg font-semibold text-gray-900">
            {copy.photosHeading}
          </h2>
          {placePhotos.length > 0 ? <PhotoCarousel photos={placePhotos} name={restaurant.name} fallbackShape="square" /> : null}
          {menuUrl ? (
            <div>
              <MenuButton menuUrl={menuUrl} restaurantName={restaurant.name} />
            </div>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="public-tips-title" className="rounded-lg border border-gray-200 bg-gray-50 p-4">
        <h2 id="public-tips-title" className="text-lg font-semibold text-gray-900">
          {copy.tipsHeading}
        </h2>
        <p className="mt-2 font-medium text-gray-900">{tip.name}</p>
        <p className="text-sm text-gray-700">{tip.body}</p>
        {note ? <p className="mt-2 text-sm text-gray-700">{note}</p> : null}
        <p className="mt-3 text-sm text-gray-600">{copy.tipsOffApp}</p>
      </section>

      <section aria-labelledby="public-ratings-title">
        <h2 id="public-ratings-title" className="text-lg font-semibold text-gray-900">
          {copy.ratingsSoon}
        </h2>
      </section>
    </article>
  );
}
