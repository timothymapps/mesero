// Typed Marketplace client (M6). docs/plan/api.md "Marketplace". Endpoints are added card by card.
import { ApplyCheckDto, BlockDto, CreateRatingBody, CreateReportBody, MatchDto, OfferDto, page, PostingDto, RankedPostingDto, RankedWorkerDto, RatingDto, RespondOfferResult, ReportDto, WorkerCardDto, WorkerProfileDto, WorkerSummariesBody, WorkerSummariesDto, WorkerVisibilityDto, type CreateApplicationBody, type CreateOfferBody, type CreatePostingBody, type CreatePostingFromShiftBody, type MatchStatus, type OfferStatus, type PatchPostingBody, type PostingStatus, type PutProfileBody } from '@mesero/contracts';
import { z } from 'zod';
import { callService, type CallContext, type ServiceConfig } from './http';

type In<T> = T extends { _input: infer I } ? I : never;

/** DELETE /blocks answers `{ removed }`; there is no contract schema for it, so the client checks the shape here. */
const Removed = z.object({ removed: z.boolean() });

export function marketplaceClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'marketplace' };
  return {
    /** Owner/manager (restaurantContext). Creates the open GIG shift and the posting; reuse `idempotencyKey` on retry. */
    createPosting: (ctx: CallContext, body: In<typeof CreatePostingBody>, idempotencyKey: string) =>
      callService(c, ctx, { method: 'POST', path: '/postings', json: body, idempotencyKey, schema: PostingDto }),
    /**
     * "Publicar como gig" (T1505), owner/manager (restaurantContext): posts an open schedule shift as it is (no second
     * shift). A repeat returns the shift's live posting.
     */
    createPostingFromShift: (ctx: CallContext, body: In<typeof CreatePostingFromShiftBody>) =>
      callService(c, ctx, { method: 'POST', path: '/postings/from-shift', json: body, schema: PostingDto }),
    listPostings: (ctx: CallContext, q: { restaurantId: string; status?: PostingStatus }) =>
      callService(c, ctx, { method: 'GET', path: '/postings', query: { restaurantId: q.restaurantId, status: q.status }, schema: PostingDto.array() }),
    patchPosting: (ctx: CallContext, id: string, body: In<typeof PatchPostingBody>) =>
      callService(c, ctx, { method: 'PATCH', path: `/postings/${encodeURIComponent(id)}`, json: body, schema: PostingDto }),
    cancelPosting: (ctx: CallContext, id: string) =>
      callService(c, ctx, { method: 'DELETE', path: `/postings/${encodeURIComponent(id)}`, schema: PostingDto }),
    /** The caller's own profile; 404 NOT_FOUND until the first PUT. Use workerContext(userId). */
    myProfile: (ctx: CallContext) => callService(c, ctx, { method: 'GET', path: '/profile/me', schema: WorkerProfileDto }),
    /** Creates or replaces the caller's profile. Use workerContext(userId). */
    putMyProfile: (ctx: CallContext, body: In<typeof PutProfileBody>) =>
      callService(c, ctx, { method: 'PUT', path: '/profile/me', json: body, schema: WorkerProfileDto }),
    /**
     * Worker search for an owner or manager (T604). Use restaurantContext(membership, requestId): the token tenant must be
     * the restaurant. Query values are sent as strings; `minRating` is a number in the input.
     */
    searchWorkers: (
      ctx: CallContext,
      query: {
        restaurantId: string;
        positionCode?: string;
        townCode?: string;
        from?: string;
        to?: string;
        minRating?: number;
        q?: string;
        cuisineType?: string;
        cursor?: string;
      },
    ) =>
      callService(c, ctx, {
        method: 'GET',
        path: '/search/workers',
        query: {
          restaurantId: query.restaurantId,
          positionCode: query.positionCode,
          townCode: query.townCode,
          from: query.from,
          to: query.to,
          minRating: query.minRating === undefined ? undefined : String(query.minRating),
          q: query.q,
          cuisineType: query.cuisineType,
          cursor: query.cursor,
        },
        schema: page(WorkerCardDto),
      }),
    /**
     * Owner/manager (restaurantContext for `restaurantId`, search:read): may the restaurant see this worker's card? True
     * for an offer, application or match with the worker, or a discoverable, unblocked worker (T1104 photo access).
     */
    workerVisibility: (ctx: CallContext, workerUserId: string, restaurantId: string) =>
      callService(c, ctx, {
        method: 'GET',
        path: `/workers/${encodeURIComponent(workerUserId)}/visibility`,
        query: { restaurantId },
        schema: WorkerVisibilityDto,
      }),
    /** Owner/manager (restaurantContext): offer the posting to a worker. Rate and tip policy come from the posting. */
    createOffer: (ctx: CallContext, body: In<typeof CreateOfferBody>) =>
      callService(c, ctx, { method: 'POST', path: '/offers', json: body, schema: OfferDto }),
    /** Worker (workerContext): apply to a public posting. 422 PAYOUTS_NOT_ENABLED once Payments is on. */
    apply: (ctx: CallContext, body: In<typeof CreateApplicationBody>) =>
      callService(c, ctx, { method: 'POST', path: '/applications', json: body, schema: OfferDto }),
    /** Worker (workerContext): is the caller already busy in the posting's window? Drives the disabled "Aplicar" (T1501). */
    applyCheck: (ctx: CallContext, postingId: string) =>
      callService(c, ctx, { method: 'GET', path: `/postings/${encodeURIComponent(postingId)}/apply-check`, schema: ApplyCheckDto }),
    /** The answering side: the worker for an OFFER (workerContext), owner/manager for an APPLICATION (restaurantContext). */
    respondToOffer: (ctx: CallContext, id: string, action: 'ACCEPT' | 'DECLINE') =>
      callService(c, ctx, { method: 'POST', path: `/offers/${encodeURIComponent(id)}/respond`, json: { action }, schema: RespondOfferResult }),
    listOffers: (ctx: CallContext, q: { role: 'restaurant' | 'worker'; status?: OfferStatus }) =>
      callService(c, ctx, { method: 'GET', path: '/offers', query: { role: q.role, status: q.status }, schema: OfferDto.array() }),
    /** Owner/manager (restaurantContext): the booked shift was worked. Body optional (minutes adjustment + reason). */
    completeMatch: (ctx: CallContext, id: string, body: { confirmedMinutes?: number; adjustmentReason?: string } = {}) =>
      callService(c, ctx, { method: 'POST', path: `/matches/${encodeURIComponent(id)}/complete`, json: body, schema: MatchDto }),
    listMatches: (ctx: CallContext, q: { role: 'restaurant' | 'worker'; status?: MatchStatus }) =>
      callService(c, ctx, { method: 'GET', path: '/matches', query: { role: q.role, status: q.status }, schema: MatchDto.array() }),
    /** Either party (ratings:write) rates a COMPLETED or PAID match; a second call within 24 h edits the rating. */
    rate: (ctx: CallContext, body: In<typeof CreateRatingBody>) =>
      callService(c, ctx, { method: 'POST', path: '/ratings', json: body, schema: RatingDto }),
    /** The match's ratings, for its two parties only (404 to anyone else). Each rating names its side by role. */
    ratingsForMatch: (ctx: CallContext, matchId: string) =>
      callService(c, ctx, { method: 'GET', path: '/ratings', query: { matchId }, schema: RatingDto.array() }),
    /** Worker (workerContext): block a restaurant. Idempotent. Expires the pending offers between the two. */
    blockRestaurant: (ctx: CallContext, restaurantId: string) =>
      callService(c, ctx, { method: 'POST', path: '/blocks', json: { restaurantId }, schema: BlockDto }),
    /** Restaurant (restaurantContext, postings:write): block a worker for the token's restaurant. */
    blockWorker: (ctx: CallContext, workerUserId: string) =>
      callService(c, ctx, { method: 'POST', path: '/blocks/restaurant', json: { workerUserId }, schema: BlockDto }),
    /** Removes the worker's own block of a restaurant. A block the restaurant made is not removable here ({ removed: false }). */
    unblockRestaurant: (ctx: CallContext, restaurantId: string) =>
      callService(c, ctx, { method: 'DELETE', path: '/blocks', query: { restaurantId }, schema: Removed }),
    /** Removes the restaurant's own block of a worker (restaurantContext). */
    unblockWorker: (ctx: CallContext, workerUserId: string) =>
      callService(c, ctx, { method: 'DELETE', path: '/blocks', query: { workerUserId }, schema: Removed }),
    /** The caller's own blocks: `worker` for the worker's blocks, `restaurant` for the token's restaurant (postings:write). */
    listBlocks: (ctx: CallContext, side: 'worker' | 'restaurant') =>
      callService(c, ctx, { method: 'GET', path: '/blocks', query: { side }, schema: BlockDto.array() }),
    /** Report a worker or a restaurant: exactly one target. Write-only; 429 after five in a day. */
    report: (ctx: CallContext, body: In<typeof CreateReportBody>) =>
      callService(c, ctx, { method: 'POST', path: '/reports', json: body, schema: ReportDto }),
    /**
     * Owner/manager (restaurantContext for `restaurantId`, search:read): the worker profiles of the restaurant's own
     * members (T1705, Equipo). Ids without a profile are left out. Max 200 ids per call.
     */
    workerSummaries: (ctx: CallContext, body: In<typeof WorkerSummariesBody>) =>
      callService(c, ctx, { method: 'POST', path: '/workers/summaries', json: body, schema: WorkerSummariesDto }),
    /** Owner/manager (restaurantContext, search:read + postings:write): ranked workers for one of its open postings (T606, FILL_GAPS). */
    recommendGaps: (ctx: CallContext, postingId: string) =>
      callService(c, ctx, { method: 'GET', path: `/recommendations/gaps/${encodeURIComponent(postingId)}`, schema: RankedWorkerDto.array() }),
    /** Worker (workerContext, profile:read): ranked open postings for the caller (T606, PREFERENCES). */
    recommendForMe: (ctx: CallContext) =>
      callService(c, ctx, { method: 'GET', path: '/recommendations/for-me', schema: RankedPostingDto.array() }),
  };
}

export type MarketplaceClient = ReturnType<typeof marketplaceClient>;
