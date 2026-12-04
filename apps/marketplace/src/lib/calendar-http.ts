// Marketplace → Calendar (T606): free/busy for (worker, range) pairs before ranking. Answers only free/busy, never
// why. Token: iss marketplace, aud calendar, scope occupancy:read, sub = the acting user (or `system` for the
// nightly job), no tenant (check-many is not tenant-scoped). Pairs are sent in chunks of 50 (Calendar's limit).
import { CheckManyDto } from '@mesero/contracts';
import { signServiceToken } from '@mesero/service-auth';

export const CALENDAR_TIMEOUT_MS = 5_000;
export const CHECK_MANY_LIMIT = 50;

export interface BusyPair {
  userId: string;
  startAt: Date;
  endAt: Date;
}

export interface OccupancyChecker {
  /** One boolean per input pair, same order: true = free. Throws when Calendar cannot answer. */
  freeMany(pairs: BusyPair[]): Promise<boolean[]>;
}

export interface HttpCalendarOptions {
  baseUrl: string;
  privateKeyPem: string;
  actorUserId: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class CalendarUnavailableError extends Error {
  constructor() {
    super('calendar unavailable');
    this.name = 'CalendarUnavailableError';
  }
}

export class HttpCalendar implements OccupancyChecker {
  constructor(private readonly opts: HttpCalendarOptions) {}

  private async chunk(pairs: BusyPair[]): Promise<boolean[]> {
    const token = await signServiceToken({
      privateKeyPem: this.opts.privateKeyPem,
      iss: 'marketplace',
      aud: 'calendar',
      sub: this.opts.actorUserId,
      scope: ['occupancy:read'],
      ttlSeconds: 60,
    });
    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(`${this.opts.baseUrl.replace(/\/+$/, '')}/api/v1/occupancy/check-many`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ items: pairs.map((p) => ({ userId: p.userId, startAt: p.startAt.toISOString(), endAt: p.endAt.toISOString() })) }),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? CALENDAR_TIMEOUT_MS),
        cache: 'no-store',
      });
    } catch {
      throw new CalendarUnavailableError();
    }
    if (res.status !== 200) throw new CalendarUnavailableError();
    const parsed = CheckManyDto.safeParse(await res.json().catch(() => null));
    if (!parsed.success || parsed.data.length !== pairs.length) throw new CalendarUnavailableError();
    return parsed.data.map((r, i) => {
      if (r.userId !== pairs[i]!.userId) throw new CalendarUnavailableError();
      return r.free;
    });
  }

  async freeMany(pairs: BusyPair[]): Promise<boolean[]> {
    const out: boolean[] = [];
    for (let i = 0; i < pairs.length; i += CHECK_MANY_LIMIT) out.push(...(await this.chunk(pairs.slice(i, i + CHECK_MANY_LIMIT))));
    return out;
  }
}

/** Dev/tests: everyone is free unless listed. */
export class FakeOccupancy implements OccupancyChecker {
  constructor(readonly busy: BusyPair[] = []) {}
  freeMany(pairs: BusyPair[]): Promise<boolean[]> {
    return Promise.resolve(
      pairs.map((p) => !this.busy.some((b) => b.userId === p.userId && b.startAt < p.endAt && p.startAt < b.endAt)),
    );
  }
}
