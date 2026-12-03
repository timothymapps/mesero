'use client';

import { useState, type FormEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { deleteImport, importIcs } from './actions';
import { meErrorMessage } from './messages';

const MAX_BYTES = 1024 * 1024;

type Done = { blockCount: number };

/** Uploads an .ics file. Only busy time is stored; the privacy sentence is always shown above the form. */
export function IcsUploadForm() {
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDone(null);
    setMessage(null);
    setError(null);
    if (!file) {
      setError(esPR.me.calendar.noFile);
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(esPR.me.calendar.fileTooLarge);
      return;
    }
    const formData = new FormData();
    formData.set('file', file);
    setPending(true);
    try {
      const result = await importIcs(formData);
      if (result.ok) setDone({ blockCount: result.data.blockCount });
      else setError(meErrorMessage(result.code));
    } catch {
      setError(esPR.me.errors.generic);
    } finally {
      setPending(false);
    }
  }

  async function onDelete() {
    setDone(null);
    setMessage(null);
    setError(null);
    setPending(true);
    try {
      const result = await deleteImport();
      if (result.ok) setMessage(esPR.me.calendar.deleted);
      else setError(meErrorMessage(result.code));
    } catch {
      setError(esPR.me.errors.generic);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-base font-semibold text-gray-900">{esPR.me.calendar.title}</h2>
      <p className="text-sm text-gray-700">{esPR.me.calendar.privacy}</p>
      <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          {esPR.me.calendar.fileLabel}
          <input
            type="file"
            accept=".ics,text/calendar"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-sm"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-60"
          >
            {pending ? esPR.me.calendar.uploading : esPR.me.calendar.upload}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onDelete}
            className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60"
          >
            {esPR.me.calendar.deleteImport}
          </button>
        </div>
      </form>
      {done ? (
        <p role="status" className="text-sm text-green-700">
          {esPR.me.calendar.uploaded} {esPR.me.calendar.blockCount}: {done.blockCount}
        </p>
      ) : null}
      {message ? <p role="status" className="text-sm text-green-700">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
