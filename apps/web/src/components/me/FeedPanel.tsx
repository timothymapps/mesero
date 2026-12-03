'use client';

import { useState } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { createFeedToken, revokeFeedToken } from './actions';
import { meErrorMessage } from './messages';

/**
 * Personal ICS feed. The URL is returned once by Calendar and kept only in component state:
 * it is not logged, stored in the URL or rendered after a reload.
 */
export function FeedPanel() {
  const [url, setUrl] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const result = await createFeedToken();
      if (result.ok) setUrl(result.data.url);
      else setError(meErrorMessage(result.code));
    } catch {
      setError(esPR.me.errors.generic);
    } finally {
      setPending(false);
    }
  }

  async function revoke() {
    setPending(true);
    setError(null);
    try {
      const result = await revokeFeedToken();
      if (result.ok) {
        setUrl(null);
        setMessage(esPR.me.calendar.feedRevoked);
      } else setError(meErrorMessage(result.code));
    } catch {
      setError(esPR.me.errors.generic);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-gray-900">{esPR.me.calendar.feedTitle}</h2>
      <p className="text-sm text-gray-700">{esPR.me.calendar.feedBody}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={create}
          className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-60"
        >
          {esPR.me.calendar.createFeed}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={revoke}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60"
        >
          {esPR.me.calendar.revokeFeed}
        </button>
      </div>
      {url ? (
        <div className="flex flex-col gap-1">
          <label className="text-sm text-gray-700" htmlFor="feed-url">
            {esPR.me.calendar.feedUrlLabel}
          </label>
          <input id="feed-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md border border-gray-300 px-2 py-1 font-mono text-xs" />
          <p className="text-xs text-gray-600">{esPR.me.calendar.feedCreated}</p>
        </div>
      ) : null}
      {message ? <p role="status" className="text-sm text-green-700">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
