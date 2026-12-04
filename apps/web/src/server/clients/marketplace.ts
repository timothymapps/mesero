// Typed Marketplace client (M6). docs/plan/api.md "Marketplace". Endpoints are added card by card.
import { WorkerProfileDto, type PutProfileBody } from '@mesero/contracts';
import { callService, type CallContext, type ServiceConfig } from './http';

type In<T> = T extends { _input: infer I } ? I : never;

export function marketplaceClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'marketplace' };
  return {
    /** The caller's own profile; 404 NOT_FOUND until the first PUT. Use workerContext(userId). */
    myProfile: (ctx: CallContext) => callService(c, ctx, { method: 'GET', path: '/profile/me', schema: WorkerProfileDto }),
    /** Creates or replaces the caller's profile. Use workerContext(userId). */
    putMyProfile: (ctx: CallContext, body: In<typeof PutProfileBody>) =>
      callService(c, ctx, { method: 'PUT', path: '/profile/me', json: body, schema: WorkerProfileDto }),
  };
}

export type MarketplaceClient = ReturnType<typeof marketplaceClient>;
