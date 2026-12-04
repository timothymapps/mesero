import { esPR } from '@mesero/ui/i18n';
import { PhotoSection } from 'components/me/profile/PhotoSection';
import { ProfileForm } from 'components/me/profile/ProfileForm';
import { loadMyProfile } from 'components/me/profile/actions';
import { googlePhotoOf } from 'components/me/profile/google-photo';
import { requireUser } from 'lib/session';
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

  return (
    <section className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-gray-900">{esPR.me.profile.title}</h1>
        <p className="text-sm text-gray-600">{esPR.me.profile.subtitle}</p>
      </header>
      {result.ok ? (
        <>
          <PhotoSection
            photoUrl={result.data?.photoUrl ?? null}
            name={user.name}
            googlePhotoAvailable={googlePhotoAvailable}
            uploadsEnabled={blobStore() !== null}
          />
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
