'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { subscribePushAction, unsubscribePushAction } from './actions';
import { pushErrorMessage } from './messages';
import { currentSupportInputs, pushSupport, urlBase64ToUint8Array, type PushSupport } from './push-support';

/** Opt-in for Web Push on this device. Registers /sw.js, asks permission, and stores the subscription server-side. */
export function PushOptIn({ vapidPublicKey }: { vapidPublicKey: string }) {
  const copy = esPR.notifications.push;
  const [support, setSupport] = useState<PushSupport | 'checking'>('checking');
  const [denied, setDenied] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const s = pushSupport(currentSupportInputs());
    setSupport(s);
    if (s !== 'supported' || !vapidPublicKey) return;
    if (Notification.permission === 'denied') setDenied(true);
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setSubscribed(Boolean(sub)))
      .catch(() => setSubscribed(false));
  }, [vapidPublicKey]);

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      const permission = await Notification.requestPermission();
      if (permission === 'denied') {
        setDenied(true);
        return;
      }
      if (permission !== 'granted') return;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) });
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('incomplete subscription');
      const res = await subscribePushAction({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
      if (!res || !res.ok) {
        await sub.unsubscribe();
        setError(pushErrorMessage(res ? res.code : 'UNAVAILABLE'));
        return;
      }
      setSubscribed(true);
    } catch {
      setError(copy.errors.generic);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        const res = await unsubscribePushAction(endpoint);
        if (res && !res.ok) setError(pushErrorMessage(res.code));
      }
      setSubscribed(false);
    } catch {
      setError(copy.errors.generic);
    } finally {
      setBusy(false);
    }
  }

  let body: ReactNode;
  if (support === 'checking') body = null;
  else if (support === 'unsupported') body = <p className="text-sm text-foreground">{copy.unsupported}</p>;
  else if (support === 'ios-not-installed') body = <p className="text-sm text-foreground">{copy.iosNotInstalled}</p>;
  else if (!vapidPublicKey) body = <p className="text-sm text-foreground">{copy.unavailable}</p>;
  else if (denied) body = <p className="text-sm text-foreground">{copy.denied}</p>;
  else if (subscribed)
    body = (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-foreground">{copy.active}</p>
        <Button type="button" variant="outline" onClick={disable} disabled={busy} className="self-start">
          {busy ? copy.disabling : copy.disable}
        </Button>
      </div>
    );
  else
    body = (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-foreground">{copy.inactive}</p>
        <Button type="button" onClick={enable} disabled={busy} className="self-start">
          {busy ? copy.enabling : copy.enable}
        </Button>
      </div>
    );

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-foreground">{copy.heading}</h2>
      <p className="text-sm text-muted-foreground">{copy.explain}</p>
      {body}
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
