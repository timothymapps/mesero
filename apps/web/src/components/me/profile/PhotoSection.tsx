'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { Button } from 'components/ui/button';
import { removeProfilePhoto, applyGooglePhoto, uploadProfilePhoto, type ProfileResult } from './actions';

/** Same limits as the server (server/uploads/image.ts); checked here only to answer early. */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif';
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

const P = esPR.me.profile;

export interface PhotoSectionProps {
  /** The photo saved on the worker profile, or null. */
  photoUrl: string | null;
  /** Shown as initials when there is no photo. */
  name: string;
  /** True when the user has a saved profile and a Google photo that passes the image policy. */
  googlePhotoAvailable: boolean;
  /** False when the Blob store is not configured: "Subir foto" is disabled with a message. */
  uploadsEnabled?: boolean;
}

function photoErrorText(code: string): string {
  const errors: Record<string, string | undefined> = P.errors;
  return (Object.prototype.hasOwnProperty.call(errors, code) ? errors[code] : undefined) ?? P.errors.generic;
}

/** Mi perfil photo: the current picture, plus the opt-in Google photo and the removal action (T1102). */
export function PhotoSection({ photoUrl, name, googlePhotoAvailable, uploadsEnabled = true }: PhotoSectionProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(photoUrl);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<ProfileResult<{ photoUrl: string | null }>>, doneText: string) {
    setPending(true);
    setStatus(null);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        setPhoto(result.data.photoUrl);
        setStatus(doneText);
      } else {
        setError(photoErrorText(result.code));
      }
    } catch {
      setError(P.errors.generic);
    } finally {
      setPending(false);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > PHOTO_MAX_BYTES) {
      setStatus(null);
      setError(P.errors.TOO_LARGE);
      return;
    }
    const form = new FormData();
    form.set('photo', file);
    void run(() => uploadProfilePhoto(form), P.photoUploaded);
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="profile-photo-title">
      <h2 id="profile-photo-title" className="text-base font-semibold text-foreground">
        {P.photoTitle}
      </h2>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar src={photo} name={name} size={64} />
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">{photo ? P.photoHelp : P.photoNone}</p>
          <p className="text-sm text-muted-foreground">{uploadsEnabled ? P.uploadHelp : P.errors.UPLOADS_DISABLED}</p>
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInput}
              type="file"
              accept={PHOTO_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="photo-file"
              onChange={onFile}
            />
            <Button type="button" disabled={pending || !uploadsEnabled} onClick={() => fileInput.current?.click()}>
              {P.uploadPhoto}
            </Button>
            {googlePhotoAvailable ? (
              <Button type="button" variant="outline" disabled={pending} onClick={() => run(applyGooglePhoto, P.photoUpdated)}>
                {P.applyGooglePhoto}
              </Button>
            ) : null}
            {photo ? (
              <Button type="button" variant="destructive" disabled={pending} onClick={() => run(removeProfilePhoto, P.photoRemoved)}>
                {P.removePhoto}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      {pending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {P.photoWorking}
        </p>
      ) : null}
      {status && !pending ? (
        <p role="status" className="text-sm font-medium text-foreground">
          {status}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
