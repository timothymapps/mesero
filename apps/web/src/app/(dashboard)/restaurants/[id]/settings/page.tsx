import Link from 'next/link';
import { notFound } from 'next/navigation';
import { knownCuisineTypes, safeImageUrl, safeImageUrls } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { RestaurantForm } from 'components/Forms/RestaurantForm';
import type { RestaurantFormValues } from 'components/Forms/restaurantSchemas';
import { LogoSection } from 'components/owner/LogoSection';
import { RestaurantPhotosSection } from 'components/owner/RestaurantPhotosSection';
import PageHeader from 'components/common/PageHeader';
import { buttonVariants } from 'components/ui/button';
import { db } from 'lib/db';
import { imagePolicy } from 'lib/images';
import { requireUser } from 'lib/session';
import { AuthzError, requireOwner } from '../../../../../server/authz';
import { blobStore } from '../../../../../server/uploads';

export const metadata = { title: esPR.owner.settingsTitle };

type SettingsPageProps = { params: Promise<{ id: string }> };

export default async function RestaurantSettingsPage({ params }: SettingsPageProps) {
  const { id } = await params;
  await requireUser();
  try {
    await requireOwner(id);
  } catch (error) {
    if (error instanceof AuthzError) notFound();
    throw error;
  }

  const restaurant = await db().restaurant.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      townCode: true,
      addressLine: true,
      addressLine2: true,
      zipCode: true,
      latitude: true,
      longitude: true,
      description: true,
      tipPolicy: true,
      tipNote: true,
      isListed: true,
      logoUrl: true,
      placePhotoUrls: true,
      menuUrl: true,
      cuisineTypes: true,
    },
  });
  if (!restaurant) notFound();

  const defaultValues: RestaurantFormValues = {
    name: restaurant.name,
    townCode: restaurant.townCode as RestaurantFormValues['townCode'],
    addressLine: restaurant.addressLine ?? '',
    addressLine2: restaurant.addressLine2 ?? '',
    zipCode: restaurant.zipCode ?? '',
    // Decimal columns as plain text for the client form (a Decimal object cannot cross to a Client Component).
    latitude: restaurant.latitude?.toString() ?? '',
    longitude: restaurant.longitude?.toString() ?? '',
    description: restaurant.description ?? '',
    tipPolicy: restaurant.tipPolicy,
    tipNote: restaurant.tipNote ?? '',
    isListed: restaurant.isListed,
    cuisineTypes: knownCuisineTypes(restaurant.cuisineTypes),
  };

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title={`${esPR.owner.settingsTitle}: ${restaurant.name}`}
        action={
          <Link href={`/restaurants/${restaurant.id}/invites`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {esPR.owner.restaurants.invites}
          </Link>
        }
      />
      <div className="max-w-xl rounded-panel border border-border bg-card p-6 shadow-soft">
        <LogoSection
          restaurantId={restaurant.id}
          restaurantName={restaurant.name}
          logoUrl={safeImageUrl(restaurant.logoUrl, imagePolicy())}
          uploadsEnabled={blobStore() !== null}
        />
      </div>
      <div className="max-w-xl rounded-panel border border-border bg-card p-6 shadow-soft">
        <RestaurantPhotosSection
          restaurantId={restaurant.id}
          placePhotoUrls={safeImageUrls(restaurant.placePhotoUrls, imagePolicy())}
          menuUrl={safeImageUrl(restaurant.menuUrl, imagePolicy())}
          uploadsEnabled={blobStore() !== null}
        />
      </div>
      <div className="max-w-xl rounded-panel border border-border bg-card p-6 shadow-soft">
        <RestaurantForm mode="edit" restaurantId={restaurant.id} defaultValues={defaultValues} />
      </div>
    </section>
  );
}
