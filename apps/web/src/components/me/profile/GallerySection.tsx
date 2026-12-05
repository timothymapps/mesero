'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { MAX_GALLERY_PHOTOS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { Button } from 'components/ui/button';
import type { ProfileResult } from './actions';
import { removeGalleryPhoto, reorderGalleryPhotos, uploadGalleryPhoto } from './gallery-actions';
import { PHOTO_ACCEPT, PHOTO_MAX_BYTES } from './PhotoSection';

const P = esPR.me.profile;
const G = P.gallery;

export interface GallerySectionProps {
  /** The extra photos saved on the worker profile, in display order. */
  galleryUrls: readonly string[];
  /** False when the Blob store is not configured: "Añadir foto" is disabled with a message. */
  uploadsEnabled?: boolean;
}

function errorText(code: string): string {
  const errors: Record<string, string | undefined> = P.errors;
  return (Object.prototype.hasOwnProperty.call(errors, code) ? errors[code] : undefined) ?? P.errors.generic;
}

/** The order with the photo at `from` moved to `to`. */
function moved(urls: readonly string[], from: number, to: number): string[] {
  const next = [...urls];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

/** "Más fotos" in Mi perfil (T1701): up to 2 photos next to the main one; add, remove and reorder. */
export function GallerySection({ galleryUrls, uploadsEnabled = true }: GallerySectionProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<string[]>([...galleryUrls]);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const full = photos.length >= MAX_GALLERY_PHOTOS;

  async function run(action: () => Promise<ProfileResult<{ galleryUrls?: string[] }>>, doneText: string) {
    setPending(true);
    setStatus(null);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        setPhotos(result.data.galleryUrls ?? []);
        setStatus(doneText);
      } else {
        setError(errorText(result.code));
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
    void run(() => uploadGalleryPhoto(form), G.added);
  }

  const altOf = (index: number) => G.photoAlt.replace('{n}', String(index + 1)).replace('{total}', String(photos.length));

  return (
    <section className="flex flex-col gap-3" aria-labelledby="profile-gallery-title">
      <h2 id="profile-gallery-title" className="text-base font-semibold text-foreground">
        {G.title}
      </h2>
      <p className="text-sm text-muted-foreground">{G.help}</p>
      {photos.length === 0 ? <p className="text-sm text-muted-foreground">{G.none}</p> : null}
      {photos.length > 0 ? (
        <ul className="flex flex-wrap gap-4" aria-label={G.title}>
          {photos.map((url, index) => (
            <li key={url} className="flex flex-col items-start gap-2">
              <Avatar src={url} name={altOf(index)} shape="square" size={96} />
              <div className="flex flex-wrap gap-1">
                {index > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    aria-label={`${G.moveUp}: ${altOf(index)}`}
                    onClick={() => run(() => reorderGalleryPhotos(moved(photos, index, index - 1)), G.reordered)}
                  >
                    {G.moveUp}
                  </Button>
                ) : null}
                {index < photos.length - 1 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    aria-label={`${G.moveDown}: ${altOf(index)}`}
                    onClick={() => run(() => reorderGalleryPhotos(moved(photos, index, index + 1)), G.reordered)}
                  >
                    {G.moveDown}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                  aria-label={`${G.remove}: ${altOf(index)}`}
                  onClick={() => run(() => removeGalleryPhoto(url), G.removed)}
                >
                  {G.remove}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {uploadsEnabled ? null : <p className="text-sm text-muted-foreground">{P.errors.UPLOADS_DISABLED}</p>}
      {full ? <p className="text-sm text-muted-foreground">{G.full}</p> : null}
      <div>
        <input
          ref={fileInput}
          type="file"
          accept={PHOTO_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="gallery-file"
          onChange={onFile}
        />
        <Button type="button" disabled={pending || !uploadsEnabled || full} onClick={() => fileInput.current?.click()}>
          {G.add}
        </Button>
      </div>
      {pending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {G.working}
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
