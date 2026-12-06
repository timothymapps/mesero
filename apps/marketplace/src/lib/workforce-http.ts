// Marketplace → Workforce (T607): the open GIG shift behind every posting. One gateway per request, bound to the
// acting owner/manager and the restaurant; every call mints a short-lived ES256 token (iss marketplace,
// aud workforce, sub = acting user, tenant = restaurant). Workforce decides from scopes alone, so Marketplace only
// calls it for callers that already hold postings:write for that tenant (Core gives that to OWNER/MANAGER only).
// Anything that is not the expected success is UNAVAILABLE to the caller, except Workforce's own client errors
// (4xx problem codes), which are passed through so the owner sees the real reason.
import { createHash } from 'node:crypto';
import { POSITION_LABELS, PositionList, ShiftDto, type PositionCode, type ShiftDto as ShiftDtoT } from '@mesero/contracts';
import { signServiceToken } from '@mesero/service-auth';
import { MarketplaceError } from '../server/errors';

export const WORKFORCE_TIMEOUT_MS = 5_000;

export interface GigShiftInput {
  restaurantId: string;
  positionCode: PositionCode;
  startAt: string;
  endAt: string;
  hourlyRateCents: number;
  note?: string;
}

/** What postings need from Workforce. */
export interface WorkforceGateway {
  /** Creates (or, for a repeated key, returns) the open GIG shift. */
  createGigShift(input: GigShiftInput, idempotencyKey: string): Promise<{ shiftId: string }>;
  /** Cancels the shift; already-cancelled is success. */
  cancelShift(shiftId: string): Promise<void>;
  /**
   * T1505 "Publicar como gig": the open schedule shift becomes the posting's shift (source GIG, this rate). Returns the
   * shift (position and times come from it). Workforce refuses staffed, closed, started or beyond-horizon shifts.
   */
  postShiftAsGig(shiftId: string, input: { hourlyRateCents: number; note?: string }): Promise<ShiftDtoT>;
  /** T1505: the posting was cancelled; the shift goes back to an open schedule shift. Already back/cancelled/gone is success. */
  unpostGigShift(shiftId: string): Promise<void>;
  /**
   * T609: puts the booked worker on the open GIG shift (key = match id). `booked` on success; a definite refusal
   * is `WORKER_BUSY` (Calendar says the person is occupied) or `SHIFT_UNAVAILABLE` (taken, cancelled, gone).
   * Anything uncertain throws UNAVAILABLE and the caller retries with the same key.
   */
  bookShift(shiftId: string, worker: { userId: string; displayName: string }, matchId: string): Promise<BookOutcome>;
}

export type BookOutcome = { ok: true } | { ok: false; reason: 'WORKER_BUSY' | 'SHIFT_UNAVAILABLE' };

export interface HttpWorkforceOptions {
  baseUrl: string;
  privateKeyPem: string;
  actorUserId: string;
  tenantId: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Workforce shift idempotency key derived from the posting request's key (UUID shaped, deterministic). */
export function shiftKeyFor(postingKey: string): string {
  const h = createHash('sha256').update(`posting-shift:${postingKey}`).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const PASS_THROUGH = new Set(['VALIDATION', 'FORBIDDEN', 'FORBIDDEN_TENANT', 'IDEMPOTENCY_CONFLICT', 'CONFLICT', 'NOT_FOUND', 'UNPROCESSABLE', 'BEYOND_HORIZON']);

export class HttpWorkforce implements WorkforceGateway {
  private readonly base: string;
  private readonly doFetch: typeof fetch;

  constructor(private readonly opts: HttpWorkforceOptions) {
    this.base = `${opts.baseUrl.replace(/\/+$/, '')}/api/v1`;
    this.doFetch = opts.fetch ?? fetch;
  }

  private async call(
    method: string,
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
    scope: string[] = ['shifts:read', 'shifts:write'],
  ): Promise<Response> {
    const token = await signServiceToken({
      privateKeyPem: this.opts.privateKeyPem,
      iss: 'marketplace',
      aud: 'workforce',
      sub: this.opts.actorUserId,
      tenant: this.opts.tenantId,
      scope,
      ttlSeconds: 60,
    });
    try {
      return await this.doFetch(`${this.base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...extra,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? WORKFORCE_TIMEOUT_MS),
        cache: 'no-store',
      });
    } catch {
      throw new MarketplaceError('UNAVAILABLE');
    }
  }

  /** Maps a non-success response: Workforce client errors keep their code (no detail), the rest is UNAVAILABLE. */
  private async fail(res: Response): Promise<never> {
    if (res.status >= 400 && res.status < 500) {
      const problem = (await res.json().catch(() => null)) as { code?: unknown } | null;
      if (typeof problem?.code === 'string' && PASS_THROUGH.has(problem.code)) {
        throw new MarketplaceError(problem.code as 'VALIDATION');
      }
    }
    throw new MarketplaceError('UNAVAILABLE');
  }

  private async positionId(restaurantId: string, code: PositionCode): Promise<string> {
    const find = async () => {
      const res = await this.call('GET', `/positions?restaurantId=${encodeURIComponent(restaurantId)}`);
      if (res.status !== 200) return this.fail(res);
      const list = PositionList.safeParse(await res.json());
      if (!list.success) throw new MarketplaceError('UNAVAILABLE');
      return list.data.items.find((p) => p.code === code)?.id;
    };
    const existing = await find();
    if (existing) return existing;
    const res = await this.call('POST', '/positions', { restaurantId, code, name: POSITION_LABELS[code] });
    if (res.status === 201) {
      const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
      if (typeof body?.id === 'string') return body.id;
      throw new MarketplaceError('UNAVAILABLE');
    }
    // Another request created it first.
    if (res.status === 409) {
      const again = await find();
      if (again) return again;
    }
    return this.fail(res);
  }

  async createGigShift(input: GigShiftInput, idempotencyKey: string): Promise<{ shiftId: string }> {
    const positionId = await this.positionId(input.restaurantId, input.positionCode);
    const res = await this.call(
      'POST',
      '/shifts',
      {
        restaurantId: input.restaurantId,
        positionId,
        startAt: input.startAt,
        endAt: input.endAt,
        source: 'GIG',
        hourlyRateCents: input.hourlyRateCents,
        ...(input.note ? { note: input.note } : {}),
      },
      { 'idempotency-key': idempotencyKey },
    );
    if (res.status !== 201 && res.status !== 200) return this.fail(res);
    const shift = ShiftDto.safeParse(await res.json());
    if (!shift.success || shift.data.restaurantId !== input.restaurantId) throw new MarketplaceError('UNAVAILABLE');
    return { shiftId: shift.data.id };
  }

  async cancelShift(shiftId: string): Promise<void> {
    const res = await this.call('DELETE', `/shifts/${encodeURIComponent(shiftId)}`);
    if (res.status === 200 || res.status === 404) return; // 404: never existed for this tenant; nothing to cancel
    return this.fail(res);
  }

  async postShiftAsGig(shiftId: string, input: { hourlyRateCents: number; note?: string }): Promise<ShiftDtoT> {
    const res = await this.call('POST', `/shifts/${encodeURIComponent(shiftId)}/gig`, {
      hourlyRateCents: input.hourlyRateCents,
      ...(input.note ? { note: input.note } : {}),
    });
    if (res.status !== 200) return this.fail(res);
    const shift = ShiftDto.safeParse(await res.json());
    if (!shift.success || shift.data.id !== shiftId || shift.data.restaurantId !== this.opts.tenantId) throw new MarketplaceError('UNAVAILABLE');
    return shift.data;
  }

  async unpostGigShift(shiftId: string): Promise<void> {
    const res = await this.call('DELETE', `/shifts/${encodeURIComponent(shiftId)}/gig`);
    if (res.status === 200 || res.status === 404) return; // 404: gone for this tenant; nothing to put back
    return this.fail(res);
  }

  async bookShift(shiftId: string, worker: { userId: string; displayName: string }, matchId: string): Promise<BookOutcome> {
    const res = await this.call(
      'POST',
      `/shifts/${encodeURIComponent(shiftId)}/book`,
      { userId: worker.userId, displayName: worker.displayName },
      { 'idempotency-key': matchId },
      ['shifts:book'],
    );
    if (res.status === 200) {
      const shift = ShiftDto.safeParse(await res.json());
      if (shift.success && shift.data.id === shiftId && shift.data.userId === worker.userId) return { ok: true };
      throw new MarketplaceError('UNAVAILABLE');
    }
    const problem = (await res.json().catch(() => null)) as { code?: unknown } | null;
    if (res.status === 409 && problem?.code === 'OCCUPIED') return { ok: false, reason: 'WORKER_BUSY' };
    if ((res.status === 409 && problem?.code === 'CONFLICT') || res.status === 404 || (res.status === 422 && problem?.code === 'UNPROCESSABLE')) {
      return { ok: false, reason: 'SHIFT_UNAVAILABLE' };
    }
    throw new MarketplaceError('UNAVAILABLE');
  }
}
