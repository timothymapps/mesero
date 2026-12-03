// Workforce → Calendar occupancy client over HTTP (docs/plan/api.md "Calendar"). One instance per request,
// bound to the acting user and the restaurant: every call mints a short-lived ES256 service token
// (iss workforce, aud calendar, sub = acting user, tenant = restaurant, scope occupancy:reserve).
// Calendar answers 409 OCCUPIED with no detail; anything else that is not a success is an outage to the
// caller (the shift service fails closed with 503 UNAVAILABLE and compensates).
import { ReservationDto } from '@mesero/contracts';
import { signServiceToken } from '@mesero/service-auth';
import { OccupiedError, type CalendarClient, type Reservation, type ReserveInput } from '../server/shifts/calendar';

export const CALENDAR_TIMEOUT_MS = 5_000;

export interface HttpCalendarOptions {
  baseUrl: string;
  privateKeyPem: string;
  actorUserId: string;
  tenantId: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class CalendarHttpError extends Error {
  constructor(readonly status: number) {
    super(`calendar responded ${status}`);
    this.name = 'CalendarHttpError';
  }
}

export class HttpCalendarClient implements CalendarClient {
  private readonly base: string;
  private readonly doFetch: typeof fetch;

  constructor(private readonly opts: HttpCalendarOptions) {
    this.base = `${opts.baseUrl.replace(/\/+$/, '')}/api/v1/occupancy`;
    this.doFetch = opts.fetch ?? fetch;
  }

  private async call(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> {
    const token = await signServiceToken({
      privateKeyPem: this.opts.privateKeyPem,
      iss: 'workforce',
      aud: 'calendar',
      sub: this.opts.actorUserId,
      tenant: this.opts.tenantId,
      scope: ['occupancy:reserve'],
      ttlSeconds: 60,
    });
    return this.doFetch(`${this.base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...extra,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? CALENDAR_TIMEOUT_MS),
      cache: 'no-store',
    });
  }

  async reserve(input: ReserveInput, idempotencyKey: string): Promise<Reservation> {
    const res = await this.call(
      'POST',
      '/reserve',
      {
        userId: input.userId,
        restaurantId: input.restaurantId,
        startAt: input.startAt.toISOString(),
        endAt: input.endAt.toISOString(),
        ...(input.ttlSeconds !== undefined ? { ttlSeconds: input.ttlSeconds } : {}),
        ...(input.replacesReservationId ? { replacesReservationId: input.replacesReservationId } : {}),
      },
      { 'idempotency-key': idempotencyKey },
    );
    if (res.status === 409) {
      const problem = (await res.json().catch(() => null)) as { code?: unknown } | null;
      if (problem?.code === 'OCCUPIED') throw new OccupiedError();
    }
    if (res.status !== 201) throw new CalendarHttpError(res.status);
    const dto = ReservationDto.parse(await res.json());
    return { reservationId: dto.reservationId, expiresAt: new Date(dto.expiresAt) };
  }

  async commit(reservationId: string, shiftId: string): Promise<void> {
    const res = await this.call('POST', `/${encodeURIComponent(reservationId)}/commit`, { shiftId });
    if (res.status !== 204) throw new CalendarHttpError(res.status);
  }

  async release(reservationId: string): Promise<void> {
    const res = await this.call('DELETE', `/${encodeURIComponent(reservationId)}`);
    if (res.status !== 204) throw new CalendarHttpError(res.status);
  }
}
