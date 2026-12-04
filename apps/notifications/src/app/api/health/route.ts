/** Liveness only: no database call, no configuration details. */
export function GET() {
  return Response.json({ ok: true, service: 'notifications' });
}
