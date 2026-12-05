'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { MAX_PLACE_PHOTOS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { Button } from 'components/ui/button';
import {
  removeRestaurantImage,
  uploadRestaurantImage,
  type RestaurantImageKind,
  type RestaurantPhotosResult,
} from '../../actions/restaurant-photos';

const F = esPR.owner.photos;
/** Same limits as the server (server/uploads/image.ts); checked here only to answer early. */
const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif';
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

export interface RestaurantPhotosSectionProps {
  restaurantId: string;
  placePhotoUrls: readonly string[];
  menuUrl: string | null;
  /** False when the Blob store is not configured: the upload buttons are disabled with a message. */
  uploadsEnabled: boolean;
}

/** What the next file picked is for: a new image of `kind`, or the replacement of `replace`. */
type Target = { kind: RestaurantImageKind; replace: string | null };

/** "Fotos y menú" on restaurant settings (T1701): up to 2 photos of the place and 1 menu photo. */
export function RestaurantPhotosSection({ restaurantId, placePhotoUrls, menuUrl, uploadsEnabled }: RestaurantPhotosSectionProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const target = useRef<Target>({ kind: 'PLACE', replace: null });
  const [places, setPlaces] = useState<string[]>([...placePhotoUrls]);
  const [menu, setMenu] = useState<string | null>(menuUrl);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const placesFull = places.length >= MAX_PLACE_PHOTOS;

  async function run(action: () => Promise<RestaurantPhotosResult>, doneText: string) {
    setPending(true);
    setStatus(null);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        setPlaces(result.placePhotoUrls);
        setMenu(result.menuUrl);
        setStatus(doneText);
      } else {
        setError(result.error);
      }
    } catch {
      setError(F.errors.generic);
    } finally {
      setPending(false);
    }
  }

  function pick(next: Target) {
    target.current = next;
    fileInput.current?.click();
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > PHOTO_MAX_BYTES) {
      setStatus(null);
      setError(F.errors.TOO_LARGE);
      return;
    }
    const { kind, replace } = target.current;
    const form = new FormData();
    form.set('photo', file);
    void run(() => uploadRestaurantImage(restaurantId, kind, form, replace), F.uploaded);
  }

  const disabledUpload = pending || !uploadsEnabled;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="restaurant-photos-title">
      <h2 id="restaurant-photos-title" className="text-base font-semibold text-foreground">
        {F.title}
      </h2>
      <p className="text-sm text-muted-foreground">{F.intro}</p>
      {uploadsEnabled ? null : <p className="text-sm text-muted-foreground">{F.errors.UPLOADS_DISABLED}</p>}
      <input
        ref={fileInput}
        type="file"
        accept={PHOTO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="restaurant-photo-file"
        onChange={onFile}
      />

      <div className="flex flex-col gap-2" role="group" aria-labelledby="restaurant-place-title">
        <h3 id="restaurant-place-title" className="text-sm font-semibold text-foreground">
          {F.placeTitle}
        </h3>
        <p className="text-sm text-muted-foreground">{places.length === 0 ? F.placeNone : F.placeHelp}</p>
        {places.length > 0 ? (
          <ul className="flex flex-wrap gap-4">
            {places.map((url, index) => {
              const alt = F.placeAlt.replace('{n}', String(index + 1));
              return (
                <li key={url} className="flex flex-col items-start gap-2">
                  <Avatar src={url} name={alt} shape="square" size={96} />
                  <div className="flex flex-wrap gap-1">
                    <Button type="button" size="sm" variant="outline" disabled={disabledUpload} aria-label={`${F.replace}: ${alt}`} onClick={() => pick({ kind: 'PLACE', replace: url })}>
                      {F.replace}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={pending}
                      aria-label={`${F.remove}: ${alt}`}
                      onClick={() => run(() => removeRestaurantImage(restaurantId, 'PLACE', url), F.removed)}
                    >
                      {F.remove}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
        {placesFull ? <p className="text-sm text-muted-foreground">{F.placeFull}</p> : null}
        <div>
          <Button type="button" disabled={disabledUpload || placesFull} onClick={() => pick({ kind: 'PLACE', replace: null })}>
            {F.addPlace}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2" role="group" aria-labelledby="restaurant-menu-title">
        <h3 id="restaurant-menu-title" className="text-sm font-semibold text-foreground">
          {F.menuTitle}
        </h3>
        <p className="text-sm text-muted-foreground">{F.menuHelp}</p>
        {menu ? <Avatar src={menu} name={F.menuAlt} shape="square" size={96} /> : <p className="text-sm text-muted-foreground">{F.menuNone}</p>}
        <div className="flex flex-wrap gap-2">
          {menu ? (
            <>
              <Button type="button" disabled={disabledUpload} aria-label={`${F.replace}: ${F.menuAlt}`} onClick={() => pick({ kind: 'MENU', replace: menu })}>
                {F.replace}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                aria-label={`${F.remove}: ${F.menuAlt}`}
                onClick={() => run(() => removeRestaurantImage(restaurantId, 'MENU', menu), F.removed)}
              >
                {F.remove}
              </Button>
            </>
          ) : (
            <Button type="button" disabled={disabledUpload} onClick={() => pick({ kind: 'MENU', replace: null })}>
              {F.uploadMenu}
            </Button>
          )}
        </div>
      </div>

      {pending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {F.working}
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
