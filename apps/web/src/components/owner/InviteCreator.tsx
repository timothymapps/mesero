'use client';

import { controlClasses } from 'components/ui/input';
import { buttonVariants } from 'components/ui/button';
import { useId, useState, type FormEvent } from 'react';
import { esPR } from '@mesero/ui/i18n';
import { createInvite } from '../../actions/restaurants';
import { INVITE_ROLES, type InviteRoleValue } from '../Forms/restaurantSchemas';

type InviteCreatorProps = { restaurantId: string };

/** Creates an invite and shows its link once. The raw token only exists in this response. */
export function InviteCreator({ restaurantId }: InviteCreatorProps) {
  const id = useId();
  const [role, setRole] = useState<InviteRoleValue>('STAFF');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setCopied(false);
    try {
      const result = await createInvite(restaurantId, { role });
      if (!result.ok) {
        setError(result.error);
        setLink(null);
        return;
      }
      setLink(`${window.location.origin}${result.url}`);
    } finally {
      setPending(false);
    }
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const selectId = `${id}-role`;
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4 rounded-panel border border-border bg-card p-4 shadow-soft">
      <h2 id={`${id}-title`} className="text-base font-semibold text-gray-900">
        {esPR.owner.invites.createTitle}
      </h2>
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={selectId} className="text-sm font-semibold text-foreground">
            {esPR.owner.invites.roleLabel}
          </label>
          <select
            id={selectId}
            value={role}
            onChange={(event) => setRole(event.target.value as InviteRoleValue)}
            className={controlClasses}
          >
            {INVITE_ROLES.map((value) => (
              <option key={value} value={value}>
                {esPR.owner.invites.roles[value]}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={pending}
          className={buttonVariants()}
        >
          {pending ? esPR.owner.invites.creating : esPR.owner.invites.create}
        </button>
      </form>

      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}

      {link ? (
        <div className="flex flex-col gap-2">
          <p role="status" className="text-sm text-gray-900">
            {esPR.owner.invites.created}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-gray-100 px-2 py-1 text-xs text-gray-900">{link}</code>
            <button
              type="button"
              onClick={copyLink}
              className="rounded-md border border-gray-300 px-3 py-1 text-sm text-gray-900"
            >
              {esPR.owner.invites.copy}
            </button>
            {copied ? <span className="text-sm text-green-700">{esPR.owner.invites.copied}</span> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
