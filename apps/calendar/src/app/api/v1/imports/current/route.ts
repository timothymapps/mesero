import { route } from '../../../../../lib/http';
import { importDeps } from '../../../../../server/ics/deps';
import { deleteImport } from '../../../../../server/ics/import';

export const dynamic = 'force-dynamic';

/** Removes the acting user's imported busy times. 204 whether or not an import existed. */
export const DELETE = route(['imports:write'], async ({ actor }) => {
  await deleteImport(importDeps(), actor.userId);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
