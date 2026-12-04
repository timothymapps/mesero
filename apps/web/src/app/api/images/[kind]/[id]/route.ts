// Uploaded worker photos and restaurant logos (T1104), streamed from the private Blob store after an access check.
// Signed-out visitors, unknown ids and viewers without access all get the same 404. The access rules live in
// server/uploads/service.ts (canViewImage).
import { getSession } from 'lib/session';
import { accessDeps, blobStore, uploadDeps } from '../../../../../server/uploads';
import { serveImage } from '../../../../../server/uploads/service';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string; id: string }> }): Promise<Response> {
  const { kind, id } = await ctx.params;
  const viewer = await getSession();
  return serveImage({ repo: uploadDeps().repo, blob: blobStore(), access: accessDeps() }, viewer, kind, id);
}
