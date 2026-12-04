// Typed Marketplace client (M6). docs/plan/api.md "Marketplace". Endpoints are added card by card.
import { page, PostingDto, WorkerCardDto, WorkerProfileDto, type CreatePostingBody, type PatchPostingBody, type PostingStatus, type PutProfileBody } from '@mesero/contracts';
import { callService, type CallContext, type ServiceConfig } from './http';

type In<T> = T extends { _input: infer I } ? I : never;

export function marketplaceClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'marketplace' };
  return {
    /** Owner/manager (restaurantContext). Creates the open GIG shift and the posting; reuse `idempotencyKey` on retry. */
    createPosting: (ctx: CallContext, body: In<typeof CreatePostingBody>, idempotencyKey: string) =>
      callService(c, ctx, { method: 'POST', path: '/postings', json: body, idempotencyKey, schema: PostingDto }),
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
          cursor: query.cursor,
        },
        schema: page(WorkerCardDto),
      }),
  };
}

export type MarketplaceClient = ReturnType<typeof marketplaceClient>;
