import { ImportResultDto } from '@mesero/contracts';
import { problemResponse, respond, route } from '../../../../lib/http';
import { importDeps } from '../../../../server/ics/deps';
import { importIcs } from '../../../../server/ics/import';

export const dynamic = 'force-dynamic';

/** Allowance for the multipart envelope (boundaries, part headers) on top of the file itself. */
const MULTIPART_OVERHEAD = 16 * 1024;

/** Uploads a calendar file (multipart field `file`) and replaces the acting user's imported busy times. */
export const POST = route(['imports:write'], async ({ req, actor }) => {
  const deps = importDeps();
  const limit = deps.cfg.ICS_MAX_BYTES;

  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > limit + MULTIPART_OVERHEAD) return problemResponse(413, 'VALIDATION', 'file too large');

  // Hard byte cap on the raw body, also for chunked uploads that send no content-length.
  const raw = await readCapped(req, limit + MULTIPART_OVERHEAD);
  if (raw === null) return problemResponse(413, 'VALIDATION', 'file too large');
  let form: FormData;
  try {
    form = await new Request(req.url, { method: 'POST', headers: req.headers, body: raw }).formData();
  } catch {
    return problemResponse(400, 'VALIDATION', 'body must be multipart/form-data');
  }

  const file = form.get('file');
  if (!(file instanceof Blob)) return problemResponse(400, 'VALIDATION', 'file is required', { file: 'required' });
  if (file.size > limit) return problemResponse(413, 'VALIDATION', 'file too large');

  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await importIcs(deps, actor.userId, bytes);
  return respond(ImportResultDto, { status: 200, body: result });
});

/** The request body, or null as soon as it exceeds `max` bytes (the rest is never read). */
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
