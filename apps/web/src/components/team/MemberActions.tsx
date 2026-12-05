'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { setMembershipStatus } from '../../actions/hiring';
import { hiringErrorMessage } from './messages';
import type { MembershipStatusValue } from './types';

type Target = 'ACTIVE' | 'REJECTED' | 'ENDED';

type MemberActionsProps = { membershipId: string; status: MembershipStatusValue };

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
        <Button type="button" disabled={pending} onClick={() => change('ACTIVE')}>
          {pending ? busyLabel : esPR.team.actions.hire}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => change('REJECTED')}>
          {esPR.team.actions.reject}
        </Button>
      </>
    );
  } else if (status === 'ACTIVE' && !confirmingEnd) {
    controls = (
      <Button type="button" variant="destructive" disabled={pending} onClick={() => setConfirmingEnd(true)}>
        {esPR.team.actions.end}
      </Button>
    );
  } else if (status === 'ACTIVE') {
    controls = (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-foreground">{esPR.team.actions.endQuestion}</span>
        <Button type="button" variant="destructive" disabled={pending} onClick={() => change('ENDED')}>
          {pending ? busyLabel : esPR.team.actions.confirmEnd}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirmingEnd(false)}>
          {esPR.team.actions.cancelEnd}
        </Button>
      </div>
    );
  } else if (status === 'ENDED') {
    controls = (
      <Button type="button" variant="outline" disabled={pending} onClick={() => change('ACTIVE')}>
        {pending ? busyLabel : esPR.team.actions.rehire}
      </Button>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {controls ? <div className="flex flex-wrap items-center gap-2">{controls}</div> : null}
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
