// Worker search for owners and managers (T604). Spec: docs/marketplace-search.md (§2 who can be found, §3 filters,
// §4 ranking and cursor, §5 DTO). Raw SQL is parameterised; only the schema name from schemaOf() is interpolated.
import { createHash } from 'node:crypto';
import type { ImageUrlPolicy, SearchWorkersQuery, WorkerCardDto } from '@mesero/contracts';
import type { PrismaClient, WorkerProfile } from '../../generated/prisma/client';
import { schemaOf } from '../../lib/db';
import { MarketplaceError } from '../../server/errors';
import { toWorkerCard } from '../profile/profile';

export const PAGE_SIZE = 20;
/** Availability windows returned per worker (§5). */
export const MAX_WINDOWS = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Largest from/to span accepted (§3). */
export const MAX_SPAN_MS = 14 * DAY_MS;
/** Default availability horizon when no from/to is given (§5). */
const DEFAULT_HORIZON_MS = 14 * DAY_MS;
/** Bayesian prior: 5 virtual ratings of 3.5 (same as @mesero/matching). */
const PRIOR_RATING = 3.5;
const PRIOR_COUNT = 5;
const QUERY_MIN = 2;
const QUERY_MAX = 80;

export type SearchFilters = Omit<SearchWorkersQuery, 'restaurantId'>;

export interface SearchInput {
  restaurantId: string;
  actorUserId: string;
  query: SearchFilters;
  now: Date;
  /** Photos outside this policy are shown as null (T1100). */
  images: ImageUrlPolicy;
}

export interface SearchResult {
  items: WorkerCardDto[];
  nextCursor: string | null;
}

/** Normalised, validated filters. Nulls mean "not set". */
export interface NormalizedFilters {
  positionCode: string | null;
  townCode: string | null;
  minRating: number | null;
  q: string | null;
  from: string | null;
  to: string | null;
  /** A cuisine the worker's profile lists (T1703); null = any. */
  cuisineType: string | null;
}

interface CursorPosition {
  /** 1 when the worker shares availability with the restaurant. */
  s: 0 | 1;
  /** Sort rank as numeric text, exactly as SQL rounded it. */
  r: string;
  u: string;
}

const CURSOR_VERSION = 1;
const RANK_TEXT = /^\d+(\.\d+)?$/;

function invalid(message: string, field: string): MarketplaceError {
  return new MarketplaceError('VALIDATION', message, { [field]: message });
}

/** Validates the filters (§3). Throws VALIDATION; never echoes input values. */
export function normalizeFilters(query: SearchFilters): NormalizedFilters {
  const trimmed = query.q?.trim() ?? '';
  let q: string | null = null;
  if (trimmed.length > 0) {
    if (trimmed.length < QUERY_MIN || trimmed.length > QUERY_MAX) {
      throw invalid(`q must be ${QUERY_MIN}-${QUERY_MAX} characters`, 'q');
    }
    q = trimmed;
  }

  const hasFrom = query.from !== undefined;
  const hasTo = query.to !== undefined;
  if (hasFrom !== hasTo) throw invalid('from and to must be given together', hasFrom ? 'to' : 'from');
  let from: string | null = null;
  let to: string | null = null;
  if (hasFrom && hasTo) {
    const fromMs = Date.parse(query.from!);
    const toMs = Date.parse(query.to!);
    if (!(toMs > fromMs)) throw invalid('to must be after from', 'to');
    if (toMs - fromMs > MAX_SPAN_MS) throw invalid('the range may span at most 14 days', 'to');
    from = new Date(fromMs).toISOString();
    to = new Date(toMs).toISOString();
  }

  return {
    positionCode: query.positionCode ?? null,
    townCode: query.townCode ?? null,
    minRating: query.minRating ?? null,
    q,
    from,
    to,
    cuisineType: query.cuisineType ?? null,
  };
}

/** First 16 hex chars of sha256 over the canonical filter JSON (fixed key order, nulls for unset). */
export function filterHash(restaurantId: string, f: NormalizedFilters): string {
  const canonical = JSON.stringify({
    restaurantId,
    positionCode: f.positionCode,
    townCode: f.townCode,
    minRating: f.minRating,
    q: f.q,
    from: f.from,
    to: f.to,
    // Only when set, so cursors issued before T1703 keep their hash.
    ...(f.cuisineType ? { cuisineType: f.cuisineType } : {}),
  });
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

export function encodeCursor(position: CursorPosition, hash: string): string {
  return Buffer.from(JSON.stringify({ v: CURSOR_VERSION, s: position.s, r: position.r, u: position.u, f: hash }), 'utf8').toString(
    'base64url',
  );
}

/** Decodes a cursor. Anything malformed, of another version, or for other filters is VALIDATION. */
export function decodeCursor(raw: string, hash: string): CursorPosition {
  const bad = () => invalid('cursor is not valid for these filters', 'cursor');
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw bad();
  }
  if (typeof body !== 'object' || body === null) throw bad();
  const c = body as Record<string, unknown>;
  if (c.v !== CURSOR_VERSION || c.f !== hash) throw bad();
  if (c.s !== 0 && c.s !== 1) throw bad();
  if (typeof c.r !== 'string' || !RANK_TEXT.test(c.r)) throw bad();
  if (typeof c.u !== 'string' || c.u.length < 1 || c.u.length > 64) throw bad();
  return { s: c.s, r: c.r, u: c.u };
}

/** Escapes LIKE metacharacters so `%`, `_` and `\` in q match literally. */
export function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

type RawWorkerRow = {
  user_id: string;
  first_name: string;
  last_initial: string;
  bio: string | null;
  photo_url: string | null;
  gallery_urls: string[];
  positions: WorkerProfile['positions'];
  cuisine_types: string[];
  town_codes: string[];
  preferred_days: number[];
  preferred_bands: WorkerProfile['preferredBands'];
  max_hours_per_week: number | null;
  min_hourly_cents: number | null;
  min_shift_minutes: number | null;
  max_shift_minutes: number | null;
  discoverable: boolean;
  phone_verified: boolean;
  rating_avg: number | null;
  rating_count: number;
  updated_at: Date;
  shared: number;
  rank_text: string;
};

function toProfileRow(r: RawWorkerRow): WorkerProfile {
  return {
    userId: r.user_id,
    firstName: r.first_name,
    lastInitial: r.last_initial,
    bio: r.bio,
    photoUrl: r.photo_url,
    galleryUrls: r.gallery_urls,
    positions: r.positions,
    cuisineTypes: r.cuisine_types,
    townCodes: r.town_codes,
    preferredDays: r.preferred_days,
    preferredBands: r.preferred_bands,
    maxHoursPerWeek: r.max_hours_per_week,
    minHourlyCents: r.min_hourly_cents,
    minShiftMinutes: r.min_shift_minutes,
    maxShiftMinutes: r.max_shift_minutes,
    discoverable: r.discoverable,
    phoneVerified: r.phone_verified,
    ratingAvg: r.rating_avg,
    ratingCount: r.rating_count,
    updatedAt: r.updated_at,
  };
}

/**
 * One page of discoverable workers for `restaurantId`, excluding the caller and anyone blocked either way.
 * Availability is included only for workers who shared it with this restaurant (E18).
 */
export async function searchWorkers(prisma: PrismaClient, input: SearchInput): Promise<SearchResult> {
  const { restaurantId, actorUserId, now } = input;
  const f = normalizeFilters(input.query);
  const hash = filterHash(restaurantId, f);
  const cursor = input.query.cursor === undefined ? null : decodeCursor(input.query.cursor, hash);

  const s = schemaOf(prisma);
  const t = (name: string) => `"${s}"."${name}"`;
  const params: unknown[] = [];
  const p = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };

  const restaurantRef = p(restaurantId);
  const actorRef = p(actorUserId);

  const rankSql = f.q
    ? `round(public.similarity(wp.first_name || ' ' || coalesce(wp.bio, ''), ${p(f.q)})::numeric, 4)`
    : `round(((coalesce(wp.rating_avg, ${PRIOR_RATING}) * wp.rating_count + ${PRIOR_RATING * PRIOR_COUNT}) / (wp.rating_count + ${PRIOR_COUNT}))::numeric, 4)`;

  const where: string[] = [
    'wp.discoverable = true',
    `wp.user_id <> ${actorRef}`,
    `NOT EXISTS (SELECT 1 FROM ${t('block')} b WHERE b.user_id = wp.user_id AND b.restaurant_id = ${restaurantRef})`,
  ];
  if (f.positionCode) where.push(`wp.positions @> ARRAY[${p(f.positionCode)}::text]::"${s}"."PositionCode"[]`);
  if (f.townCode) where.push(`wp.town_codes @> ARRAY[${p(f.townCode)}::text]`);
  if (f.minRating !== null) where.push(`wp.rating_avg >= ${p(f.minRating)}::double precision`);
  // T1703: the worker's profile lists the cuisine. Bound parameter; the column is text[].
  if (f.cuisineType) where.push(`wp.cuisine_types @> ARRAY[${p(f.cuisineType)}::text]`);
  if (f.q) {
    where.push(`(wp.first_name || ' ' || coalesce(wp.bio, '')) ILIKE '%' || ${p(escapeLike(f.q))} || '%'`);
  }
  if (f.from && f.to) {
    where.push(`EXISTS (
      SELECT 1 FROM ${t('worker_availability')} wa2, jsonb_array_elements(wa2.windows) w
      WHERE wa2.user_id = wp.user_id AND wa2.restaurant_id = ${restaurantRef}
        AND (w->>'startAt')::timestamptz < ${p(f.to)}::timestamptz
        AND (w->>'endAt')::timestamptz > ${p(f.from)}::timestamptz)`);
  }

  const cursorSql = cursor
    ? `WHERE ranked.shared < ${p(cursor.s)}::int
        OR (ranked.shared = ${p(cursor.s)}::int AND (ranked.sort_rank < ${p(cursor.r)}::numeric
            OR (ranked.sort_rank = ${p(cursor.r)}::numeric AND ranked.user_id > ${p(cursor.u)}::text)))`
    : '';

  const sql = `
    SELECT ranked.*, ranked.sort_rank::text AS rank_text FROM (
      SELECT wp.user_id, wp.first_name, wp.last_initial, wp.bio, wp.photo_url, wp.gallery_urls,
             wp.positions::text[] AS positions, wp.cuisine_types, wp.town_codes, wp.preferred_days,
             wp.preferred_bands::text[] AS preferred_bands, wp.max_hours_per_week, wp.min_hourly_cents,
             wp.min_shift_minutes, wp.max_shift_minutes, wp.discoverable, wp.phone_verified,
             wp.rating_avg, wp.rating_count, wp.updated_at,
             CASE WHEN wa.user_id IS NULL THEN 0 ELSE 1 END AS shared,
             ${rankSql} AS sort_rank
      FROM ${t('worker_profile')} wp
      LEFT JOIN ${t('worker_availability')} wa ON wa.user_id = wp.user_id AND wa.restaurant_id = ${restaurantRef}
      WHERE ${where.join(' AND ')}
    ) ranked
    ${cursorSql}
    ORDER BY ranked.shared DESC, ranked.sort_rank DESC, ranked.user_id ASC
    LIMIT ${PAGE_SIZE + 1}`;

  const rows = await prisma.$queryRawUnsafe<RawWorkerRow[]>(sql, ...params);
  const hasMore = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE);

  const windowsByUser = await windowsFor(prisma, {
    restaurantId,
    userIds: page.filter((r) => r.shared === 1).map((r) => r.user_id),
    from: f.from ?? new Date(now.getTime()).toISOString(),
    to: f.to ?? new Date(now.getTime() + DEFAULT_HORIZON_MS).toISOString(),
  });

  const items = page.map((r) =>
    toWorkerCard(toProfileRow(r), input.images, r.shared === 1 ? (windowsByUser.get(r.user_id) ?? []) : undefined),
  );

  const last = page[page.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor({ s: last.shared === 1 ? 1 : 0, r: last.rank_text, u: last.user_id }, hash)
      : null;
  return { items, nextCursor };
}

/** Windows overlapping [from, to) for the given shared workers, earliest first, at most MAX_WINDOWS each. */
async function windowsFor(
  prisma: PrismaClient,
  args: { restaurantId: string; userIds: string[]; from: string; to: string },
): Promise<Map<string, { startAt: string; endAt: string }[]>> {
  const out = new Map<string, { startAt: string; endAt: string }[]>();
  if (args.userIds.length === 0) return out;

  const s = schemaOf(prisma);
  const params: unknown[] = [args.restaurantId, args.to, args.from];
  const idRefs = args.userIds.map((id) => {
    params.push(id);
    return `$${params.length}`;
  });
  const rows = await prisma.$queryRawUnsafe<{ user_id: string; start_at: string; end_at: string }[]>(
    `SELECT wa.user_id, w->>'startAt' AS start_at, w->>'endAt' AS end_at
     FROM "${s}"."worker_availability" wa
     CROSS JOIN LATERAL jsonb_array_elements(wa.windows) w
     WHERE wa.restaurant_id = $1
       AND (w->>'startAt')::timestamptz < $2::timestamptz
       AND (w->>'endAt')::timestamptz > $3::timestamptz
       AND wa.user_id IN (${idRefs.join(', ')})`,
    ...params,
  );

  rows.sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  for (const r of rows) {
    const list = out.get(r.user_id) ?? [];
    if (list.length < MAX_WINDOWS) list.push({ startAt: r.start_at, endAt: r.end_at });
    out.set(r.user_id, list);
  }
  return out;
}
