'use client';

import { useState, type FormEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { Input } from 'components/ui/input';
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
      <h2 className="text-base font-semibold text-foreground">{esPR.me.calendar.title}</h2>
      <p className="text-sm text-muted-foreground">{esPR.me.calendar.privacy}</p>
      <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
          {esPR.me.calendar.fileLabel}
          <Input
            type="file"
            accept=".ics,text/calendar"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? esPR.me.calendar.uploading : esPR.me.calendar.upload}
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={onDelete}>
            {esPR.me.calendar.deleteImport}
          </Button>
        </div>
      </form>
      {done ? (
        <p role="status" className="text-sm font-medium text-foreground">
          {esPR.me.calendar.uploaded} {esPR.me.calendar.blockCount}: {done.blockCount}
        </p>
      ) : null}
      {message ? <p role="status" className="text-sm font-medium text-foreground">{message}</p> : null}
      {error ? <p role="alert" className="text-sm font-medium text-destructive">{error}</p> : null}
    </section>
  );
}
