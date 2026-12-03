'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { setMembershipStatus } from '../../actions/hiring';
import { hiringErrorMessage } from './messages';
import type { MembershipStatusValue } from './types';

type Target = 'ACTIVE' | 'REJECTED' | 'ENDED';

type MemberActionsProps = { membershipId: string; status: MembershipStatusValue };

const buttonClass =
  'rounded-md border border-gray-300 px-3 py-1 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60';

/** Owner actions for one membership row. Ending a worker requires a second, inline confirmation. */
export function MemberActions({ membershipId, status }: MemberActionsProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(to: Target) {
    setPending(true);
    setError(null);
    try {
      const result = await setMembershipStatus(membershipId, to);
      if (!result.ok) {
        setError(hiringErrorMessage(result.code));
        return;
      }
      setConfirmingEnd(false);
      router.refresh();
    } catch {
      setError(esPR.team.errors.generic);
    } finally {
      setPending(false);
    }
  }

  const busyLabel = esPR.team.actions.working;

  let controls: ReactNode = null;
  if (status === 'PENDING') {
    controls = (
      <>
        <button type="button" className={buttonClass} disabled={pending} onClick={() => change('ACTIVE')}>
          {pending ? busyLabel : esPR.team.actions.hire}
        </button>
        <button type="button" className={buttonClass} disabled={pending} onClick={() => change('REJECTED')}>
          {esPR.team.actions.reject}
        </button>
      </>
    );
  } else if (status === 'ACTIVE' && !confirmingEnd) {
    controls = (
      <button type="button" className={buttonClass} disabled={pending} onClick={() => setConfirmingEnd(true)}>
        {esPR.team.actions.end}
      </button>
    );
  } else if (status === 'ACTIVE') {
    controls = (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-gray-700">{esPR.team.actions.endQuestion}</span>
        <button
          type="button"
          className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-700 disabled:opacity-60"
          disabled={pending}
          onClick={() => change('ENDED')}
        >
          {pending ? busyLabel : esPR.team.actions.confirmEnd}
        </button>
        <button type="button" className={buttonClass} disabled={pending} onClick={() => setConfirmingEnd(false)}>
          {esPR.team.actions.cancelEnd}
        </button>
      </div>
    );
  } else if (status === 'ENDED') {
    controls = (
      <button type="button" className={buttonClass} disabled={pending} onClick={() => change('ACTIVE')}>
        {pending ? busyLabel : esPR.team.actions.rehire}
      </button>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {controls ? <div className="flex flex-wrap items-center gap-2">{controls}</div> : null}
      {error ? (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
