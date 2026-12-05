import { esPR } from '@mesero/ui/i18n';
import PageHeader from 'components/common/PageHeader';
import { GallerySection } from 'components/me/profile/GallerySection';
import { PhotoSection } from 'components/me/profile/PhotoSection';
import { ProfileForm } from 'components/me/profile/ProfileForm';
import { loadMyProfile } from 'components/me/profile/actions';
import { googlePhotoOf } from 'components/me/profile/google-photo';
import Link from 'next/link';
import { requireUser } from 'lib/session';
import { readPayoutSetup } from 'server/payouts/status';
import { blobStore } from 'server/uploads';

export const metadata = { title: esPR.me.profile.title };

/** Prefill only: the first word as the name and the first letter of the last word as the initial. The full surname is never passed on. */
function suggestedNames(name: string): { firstName: string; lastInitial: string } {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const last = words.length > 1 ? (words[words.length - 1] ?? '') : '';
  return { firstName: words[0] ?? '', lastInitial: last.charAt(0).toUpperCase() };
}

export default async function MyProfilePage() {
  const user = await requireUser();
  const result = await loadMyProfile();
  const suggested = suggestedNames(user.name ?? '');
  // The Google option needs a saved profile (the action refuses without one), so the lookup only runs then.
  const googlePhotoAvailable = result.ok && result.data !== null && (await googlePhotoOf(user.id)) !== null;
  // Applying and accepting need payouts (T1403): a note here while they are not set up. An outage shows no note.
  const payouts = result.ok ? await readPayoutSetup(user.id) : 'active';
  const payoutsMissing = payouts === 'none' || payouts === 'pending';

  return (
    <section className="flex flex-col gap-8">
      <PageHeader title={esPR.me.profile.title} subtitle={esPR.me.profile.subtitle} />
      {payoutsMissing ? (
        <p className="flex flex-wrap items-center gap-2 rounded-md border border-gray-200 p-4 text-sm text-gray-700">
          <span>{esPR.me.profile.payoutsNote}</span>
          <Link href="/me/payouts" className="font-semibold text-primary underline underline-offset-4">
            {esPR.payouts.setup}
          </Link>
        </p>
      ) : null}
      {result.ok ? (
        <>
          <PhotoSection
            photoUrl={result.data?.photoUrl ?? null}
            name={user.name}
            googlePhotoAvailable={googlePhotoAvailable}
            uploadsEnabled={blobStore() !== null}
          />
          <GallerySection galleryUrls={result.data?.galleryUrls ?? []} uploadsEnabled={blobStore() !== null} />
          <ProfileForm
            initial={result.data}
            suggestedFirstName={suggested.firstName}
            suggestedLastInitial={suggested.lastInitial}
            phoneVerified={result.data ? result.data.phoneVerified : user.phoneVerified}
          />
        </>
      ) : (
        <p role="alert" className="text-sm text-red-700">
          {result.code === 'UNAVAILABLE' ? esPR.me.profile.unavailable : esPR.me.profile.errors.generic}
        </p>
      )}
    </section>
  );
}
