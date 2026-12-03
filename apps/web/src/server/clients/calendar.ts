// Typed Calendar client (T500), the Core-facing endpoints. docs/plan/api.md "Calendar".
import {
  AvailabilityWindowsDto,
  FeedTokenDto,
  ImportResultDto,
  MyAvailabilityDto,
  MyHoursDto,
  type AvailabilityRuleInput,
} from '@mesero/contracts';
import { callService, type CallContext, type ServiceConfig } from './http';

export function calendarClient(cfg: Omit<ServiceConfig, 'service'>) {
  const c: ServiceConfig = { ...cfg, service: 'calendar' };
  return {
    myAvailability: (ctx: CallContext) =>
      callService(c, ctx, { method: 'GET', path: '/availability/me', schema: MyAvailabilityDto }),
    replaceMyRules: (ctx: CallContext, rules: AvailabilityRuleInput[]) =>
      callService(c, ctx, { method: 'PUT', path: '/availability/me', json: { rules }, schema: MyAvailabilityDto }),
    share: (ctx: CallContext, restaurantId: string) =>
      callService<void>(c, ctx, { method: 'PUT', path: `/availability/shares/${encodeURIComponent(restaurantId)}` }),
    unshare: (ctx: CallContext, restaurantId: string) =>
      callService<void>(c, ctx, { method: 'DELETE', path: `/availability/shares/${encodeURIComponent(restaurantId)}` }),
    /** Restaurant-side: needs a restaurant context; 403 FORBIDDEN when the worker has not shared. */
    availability: (ctx: CallContext, q: { userId: string; restaurantId: string; from: string; to: string; freeOnly?: boolean }) =>
      callService(c, ctx, {
        method: 'GET',
        path: '/availability',
        query: { ...q, freeOnly: q.freeOnly === undefined ? undefined : String(q.freeOnly) },
        schema: AvailabilityWindowsDto,
      }),
    myHours: (ctx: CallContext, weekStart: string) =>
      callService(c, ctx, { method: 'GET', path: '/hours/me', query: { weekStart }, schema: MyHoursDto }),
    importIcs: (ctx: CallContext, file: Blob) => {
      const form = new FormData();
      form.set('file', file, 'calendar.ics');
      return callService(c, ctx, { method: 'POST', path: '/imports', form, schema: ImportResultDto });
    },
    deleteImport: (ctx: CallContext) => callService<void>(c, ctx, { method: 'DELETE', path: '/imports/current' }),
    createFeedToken: (ctx: CallContext) =>
      callService(c, ctx, { method: 'POST', path: '/feed-token', schema: FeedTokenDto }),
    revokeFeedToken: (ctx: CallContext) => callService<void>(c, ctx, { method: 'DELETE', path: '/feed-token' }),
  };
}

export type CalendarClient = ReturnType<typeof calendarClient>;
