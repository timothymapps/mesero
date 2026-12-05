'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Avatar } from 'components/common/Avatar';
import { Button } from 'components/ui/button';
import { removeRestaurantLogo, uploadRestaurantLogo, type LogoResult } from '../../actions/restaurants';

const L = esPR.owner.logo;
/** Same limits as the server (server/uploads/image.ts); checked here only to answer early. */
const LOGO_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif';
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

export interface LogoSectionProps {
  restaurantId: string;
  restaurantName: string;
  logoUrl: string | null;
  /** False when the Blob store is not configured: "Subir logo" is disabled with a message. */
  uploadsEnabled: boolean;
}

/** "Logo" on restaurant settings (T1104): the current logo or initials, "Subir logo" and "Quitar logo". */
export function LogoSection({ restaurantId, restaurantName, logoUrl, uploadsEnabled }: LogoSectionProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [logo, setLogo] = useState<string | null>(logoUrl);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<LogoResult>, doneText: string) {
    setPending(true);
    setStatus(null);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        setLogo(result.logoUrl);
        setStatus(doneText);
      } else {
        setError(result.error);
      }
    } catch {
      setError(L.errors.generic);
    } finally {
      setPending(false);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > LOGO_MAX_BYTES) {
      setStatus(null);
      setError(L.errors.TOO_LARGE);
      return;
    }
    const form = new FormData();
    form.set('logo', file);
    void run(() => uploadRestaurantLogo(restaurantId, form), L.uploaded);
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="restaurant-logo-title">
      <h2 id="restaurant-logo-title" className="text-base font-semibold text-foreground">
        {L.title}
      </h2>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar src={logo} name={restaurantName} shape="square" size={64} />
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">{logo ? L.help : L.none}</p>
          {uploadsEnabled ? null : <p className="text-sm text-muted-foreground">{L.errors.UPLOADS_DISABLED}</p>}
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInput}
              type="file"
              accept={LOGO_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="logo-file"
              onChange={onFile}
            />
            <Button type="button" disabled={pending || !uploadsEnabled} onClick={() => fileInput.current?.click()}>
              {L.upload}
            </Button>
            {logo ? (
              <Button type="button" variant="destructive" disabled={pending} onClick={() => run(() => removeRestaurantLogo(restaurantId), L.removed)}>
                {L.remove}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      {pending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {L.working}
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
