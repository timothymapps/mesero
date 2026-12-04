import Link from 'next/link';
import { notFound } from 'next/navigation';
import { safeImageUrl } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { RestaurantForm } from 'components/Forms/RestaurantForm';
import type { RestaurantFormValues } from 'components/Forms/restaurantSchemas';
import { LogoSection } from 'components/owner/LogoSection';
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
      description: true,
      tipPolicy: true,
      tipNote: true,
      isListed: true,
      logoUrl: true,
    },
  });
  if (!restaurant) notFound();

  const defaultValues: RestaurantFormValues = {
    name: restaurant.name,
    townCode: restaurant.townCode as RestaurantFormValues['townCode'],
    addressLine: restaurant.addressLine ?? '',
    description: restaurant.description ?? '',
    tipPolicy: restaurant.tipPolicy,
    tipNote: restaurant.tipNote ?? '',
    isListed: restaurant.isListed,
  };

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-gray-900">
          {esPR.owner.settingsTitle}: {restaurant.name}
        </h1>
        <Link href={`/restaurants/${restaurant.id}/invites`} className="text-sm text-gray-900 underline">
          {esPR.owner.restaurants.invites}
        </Link>
      </header>
      <div className="max-w-xl rounded-lg border border-gray-200 bg-white p-6">
        <LogoSection
          restaurantId={restaurant.id}
          restaurantName={restaurant.name}
          logoUrl={safeImageUrl(restaurant.logoUrl, imagePolicy())}
          uploadsEnabled={blobStore() !== null}
        />
      </div>
      <div className="max-w-xl rounded-lg border border-gray-200 bg-white p-6">
        <RestaurantForm mode="edit" restaurantId={restaurant.id} defaultValues={defaultValues} />
      </div>
    </section>
  );
}
