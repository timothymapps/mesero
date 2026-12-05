// The body of "Ver detalles" (T1702) for a worker or a restaurant: the photo carousel, then name, rating, puestos,
// every cuisine chip, and "Sobre mí" or the description; for a restaurant also the tip policy and "Ver menú".
// The sheet's title is the heading, so the name here is plain text. Presentational: callers pass only the public DTO
// fields, already filtered for the viewer (signed-out visitors get no upload URLs, see server/uploads/urls
// visibleImageUrl). Never a phone number or a street address.
import type { ReactNode } from 'react';
import { POSITION_LABELS, townName, type CuisineType, type PositionCode, type TipPolicy } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { TipBadge } from 'components/gigs/TipBadge';
import { CuisineChips } from './CuisineChips';
import { MenuButton } from './MenuButton';
import { PhotoCarousel, type CarouselPhoto } from './PhotoCarousel';
import { WorkerRatingLine } from './WorkerIdentity';

const D = esPR.common.details;
const ratingFormat = new Intl.NumberFormat('es-PR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Main photo first, then the gallery, with "Foto n de Sofía T." alt text. */
export function workerPhotos(name: string, photoUrl: string | null | undefined, galleryUrls?: readonly string[] | null): CarouselPhoto[] {
  const urls = [photoUrl, ...(galleryUrls ?? [])].filter((url): url is string => Boolean(url));
  return urls.map((src, i) => ({ src, alt: D.photoAlt.worker.replace('{n}', String(i + 1)).replace('{name}', name) }));
}

/** Logo first, then the photos of the place. */
export function restaurantPhotos(name: string, logoUrl: string | null | undefined, placePhotoUrls?: readonly string[] | null): CarouselPhoto[] {
  const photos: CarouselPhoto[] = logoUrl ? [{ src: logoUrl, alt: D.photoAlt.logo.replace('{name}', name) }] : [];
  (placePhotoUrls ?? []).forEach((src, i) => {
    photos.push({ src, alt: D.photoAlt.place.replace('{n}', String(i + 1)).replace('{name}', name) });
  });
  return photos;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

export type WorkerDetailsProps = {
  name: string;
  photoUrl: string | null;
  galleryUrls?: readonly string[] | null;
  ratingAvg: number | null;
  ratingCount: number;
  positions: readonly PositionCode[];
  cuisineTypes?: readonly CuisineType[] | null;
  /** "Sobre mí", when the caller has it. */
  bio?: string | null;
  /** Page-specific facts (towns, the posting, the reasons), shown after the profile. */
  extra?: ReactNode;
};

export function WorkerDetails({ name, photoUrl, galleryUrls, ratingAvg, ratingCount, positions, cuisineTypes, bio, extra }: WorkerDetailsProps) {
  return (
    <div className="flex flex-col gap-4">
      <PhotoCarousel photos={workerPhotos(name, photoUrl, galleryUrls)} name={name} />
      <div className="flex flex-col gap-1">
        <p className="text-2xl font-semibold text-foreground">{name}</p>
        <p>
          <span className="sr-only">{`${D.rating}: `}</span>
          <WorkerRatingLine ratingAvg={ratingAvg} ratingCount={ratingCount} />
        </p>
      </div>
      {positions.length > 0 ? (
        <Section title={D.positions}>
          <ul className="flex flex-wrap gap-1">
            {positions.map((code) => (
              <li key={code} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                {POSITION_LABELS[code] ?? code}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {cuisineTypes && cuisineTypes.length > 0 ? (
        <Section title={esPR.common.cuisine.label}>
          <CuisineChips cuisineTypes={cuisineTypes} limit={Infinity} />
        </Section>
      ) : null}
      {bio?.trim() ? (
        <Section title={D.about}>
          <p className="whitespace-pre-line text-sm text-foreground">{bio.trim()}</p>
        </Section>
      ) : null}
      {extra}
    </div>
  );
}

export type RestaurantDetailsProps = {
  name: string;
  townCode: string;
  logoUrl: string | null;
  placePhotoUrls?: readonly string[] | null;
  menuUrl?: string | null;
  /** Average only (the board has no count); null shows "Nuevo". Omit where there is no rating at all. */
  ratingAvg?: number | null;
  cuisineTypes?: readonly CuisineType[] | null;
  description?: string | null;
  tipPolicy: TipPolicy;
  tipNote?: string | null;
  /** Page-specific facts (the gig: puesto, time, pay), shown after the name. */
  extra?: ReactNode;
};

export function RestaurantDetails({
  name,
  townCode,
  logoUrl,
  placePhotoUrls,
  menuUrl,
  ratingAvg,
  cuisineTypes,
  description,
  tipPolicy,
  tipNote,
  extra,
}: RestaurantDetailsProps) {
  const town = townName(townCode) ?? townCode;
  const note = tipNote?.trim() ?? '';
  return (
    <div className="flex flex-col gap-4">
      <PhotoCarousel photos={restaurantPhotos(name, logoUrl, placePhotoUrls)} name={name} fallbackShape="square" />
      <div className="flex flex-col gap-1">
        <p className="text-2xl font-semibold text-foreground">{name}</p>
        <p className="text-sm text-muted-foreground">{`${esPR.publicRestaurant.locatedIn} ${town}`}</p>
        {ratingAvg !== undefined ? (
          <p className="text-sm text-gray-700">
            <span className="sr-only">{`${D.rating}: `}</span>
            {ratingAvg === null ? D.ratingNew : `★ ${ratingFormat.format(ratingAvg)}`}
          </p>
        ) : null}
      </div>
      {extra}
      {cuisineTypes && cuisineTypes.length > 0 ? (
        <Section title={esPR.common.cuisine.label}>
          <CuisineChips cuisineTypes={cuisineTypes} limit={Infinity} />
        </Section>
      ) : null}
      {description?.trim() ? (
        <Section title={D.description}>
          <p className="whitespace-pre-line text-sm text-foreground">{description.trim()}</p>
        </Section>
      ) : null}
      <Section title={D.tips}>
        <div>
          <TipBadge policy={tipPolicy} />
        </div>
        {note ? <p className="text-sm text-foreground">{note}</p> : null}
        <p className="text-sm text-muted-foreground">{esPR.publicRestaurant.tipsOffApp}</p>
      </Section>
      {menuUrl ? (
        <div>
          <MenuButton menuUrl={menuUrl} restaurantName={name} />
        </div>
      ) : null}
    </div>
  );
}
