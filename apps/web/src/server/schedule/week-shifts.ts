// A restaurant's shifts for one week, every page (T501; shared by the board and the hours page since T1300).
import 'server-only';
import type { ShiftDto } from '@mesero/contracts';
import { workforce, type restaurantContext } from 'server/clients';

// 100 per page, 10 pages at most: a week of shifts for one restaurant never needs more.
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

export async function loadWeekShifts(
  ctx: ReturnType<typeof restaurantContext>,
  restaurantId: string,
  from: string,
  to: string,
): Promise<ShiftDto[]> {
  const items: ShiftDto[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await workforce().listShifts(ctx, { restaurantId, from, to, limit: PAGE_SIZE, cursor });
    items.push(...page.items);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return items;
}
