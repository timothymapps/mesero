'use client';

import { useActionState } from 'react';
import { POSITION_LABELS, type PositionDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { renamePositionAction, setPositionArchivedAction } from './actions';
import { positionResultMessage } from './messages';

const T = esPR.owner.positions;
const fieldClass = 'rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900';

/** One position: its label and name, an inline rename, and archive (active) or restore (archived). */
export function PositionRow({ restaurantId, position }: { restaurantId: string; position: PositionDto }) {
  const [renameState, renameDispatch, renamePending] = useActionState(renamePositionAction, null);
  const [archiveState, archiveDispatch, archivePending] = useActionState(setPositionArchivedAction, null);
  const renameMessage = positionResultMessage(renameState);
  const archiveMessage = positionResultMessage(archiveState);

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-col">
        <p className="text-sm font-semibold text-gray-900">{position.name}</p>
        <p className="text-sm text-gray-600">{POSITION_LABELS[position.code]}</p>
      </div>

      <form action={renameDispatch} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="restaurantId" value={restaurantId} />
        <input type="hidden" name="positionId" value={position.id} />
        <input type="text" name="name" required maxLength={60} defaultValue={position.name} aria-label={T.fields.name} className={fieldClass} />
        <button
          type="submit"
          disabled={renamePending}
          className="rounded-md border border-gray-300 px-2.5 py-1 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60"
        >
          {renamePending ? T.renamePending : T.rename}
        </button>
      </form>
      {renameMessage ? (
        <p role={renameState && !renameState.ok ? 'alert' : 'status'} className="text-sm text-gray-800">
          {renameMessage}
        </p>
      ) : null}

      <form action={archiveDispatch} className="flex flex-col gap-1">
        <input type="hidden" name="restaurantId" value={restaurantId} />
        <input type="hidden" name="positionId" value={position.id} />
        <input type="hidden" name="archived" value={position.archived ? 'false' : 'true'} />
        <div>
          <button
            type="submit"
            disabled={archivePending}
            className="rounded-md border border-gray-300 px-2.5 py-1 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60"
          >
            {archivePending ? T.archivePending : position.archived ? T.restore : T.archive}
          </button>
        </div>
        {!position.archived ? <p className="text-xs text-gray-600">{T.archiveNote}</p> : null}
      </form>
      {archiveMessage ? (
        <p role={archiveState && !archiveState.ok ? 'alert' : 'status'} className="text-sm text-gray-800">
          {archiveMessage}
        </p>
      ) : null}
    </li>
  );
}
