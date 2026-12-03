'use client';

import { useId, useState, type FormEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { acceptInviteAction } from '../../actions/hiring';
import { extractInviteToken } from './inviteToken';
import { hiringErrorMessage } from './messages';

type JoinFormProps = {
  /** Set on /join/[token]; when absent the form asks for a key or a pasted link (/join). */
  token?: string;
};

type JoinState = { kind: 'idle' } | { kind: 'pending' } | { kind: 'done' } | { kind: 'error'; message: string };

/** Worker-side join. Nothing about the invite is looked up before the user submits. */
export function JoinForm({ token }: JoinFormProps) {
  const inputId = useId();
  const [key, setKey] = useState('');
  const [state, setState] = useState<JoinState>({ kind: 'idle' });

  async function submit(rawToken: string) {
    setState({ kind: 'pending' });
    try {
      const result = await acceptInviteAction(rawToken);
      setState(
        result.ok ? { kind: 'done' } : { kind: 'error', message: hiringErrorMessage(result.code) },
      );
    } catch {
      setState({ kind: 'error', message: esPR.team.errors.generic });
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (token) {
      void submit(token);
      return;
    }
    const extracted = extractInviteToken(key);
    if (!extracted) {
      setState({ kind: 'error', message: esPR.team.join.invalidKey });
      return;
    }
    void submit(extracted);
  }

  if (state.kind === 'done') {
    return (
      <p role="status" className="rounded-md bg-green-50 px-4 py-3 text-sm text-green-800">
        {esPR.team.join.success}
      </p>
    );
  }

  const pending = state.kind === 'pending';
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {token ? null : (
        <div className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-sm font-medium text-gray-900">
            {esPR.team.join.keyLabel}
          </label>
          <input
            id={inputId}
            type="text"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            aria-describedby={`${inputId}-hint`}
            autoComplete="off"
            className="rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
          <p id={`${inputId}-hint`} className="text-xs text-gray-600">
            {esPR.team.join.keyHint}
          </p>
        </div>
      )}
      <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">{esPR.team.join.phoneNotice}</p>
      {state.kind === 'error' ? (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      ) : null}
      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {pending ? esPR.team.join.submitting : esPR.team.join.submit}
        </button>
      </div>
    </form>
  );
}
