import { townName, type TipPolicy } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import type { PublicRestaurant } from '../../server/public/restaurants';

const TIP_COPY: Record<TipPolicy, { name: string; body: string }> = {
  POOLED: esPR.home.tipPolicies.pozoComun,
  INDIVIDUAL: esPR.home.tipPolicies.individuales,
  NONE: esPR.home.tipPolicies.sinPropinas,
};

type RestaurantPublicViewProps = {
  restaurant: PublicRestaurant;
};

/** Presentational only: reads the known public fields and nothing else. */
export function RestaurantPublicView({ restaurant }: RestaurantPublicViewProps) {
  const town = townName(restaurant.townCode) ?? restaurant.townCode;
  const tip = TIP_COPY[restaurant.tipPolicy];
  const note = restaurant.tipNote?.trim() ?? '';
  const copy = esPR.publicRestaurant;

  return (
    <article className="mx-auto max-w-3xl space-y-8 px-4 py-10">
      <header className="flex items-center gap-4">
        {restaurant.logoUrl ? (
          // Remote logo URL: next.config has no image remotePatterns, so a plain img is used.
          <img src={restaurant.logoUrl} alt={`${copy.logoAlt} ${restaurant.name}`} loading="lazy" className="h-16 w-16 rounded-lg object-cover" />
        ) : null}
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{restaurant.name}</h1>
          <p className="text-sm text-gray-600">
            {copy.locatedIn} {town}
          </p>
        </div>
      </header>

      {restaurant.description ? <p className="text-gray-800">{restaurant.description}</p> : null}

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
