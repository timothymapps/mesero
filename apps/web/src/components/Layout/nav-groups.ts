// Sidebar groups (T1206): the shape the server layout hands to AppShell, and the pure rules both sides use to pick
// the groups to show and the current link. No React, no server imports: safe on the client and in tests.
import type { NavIconName } from './nav-icons';

export type NavItem = { href: string; label: string; icon: NavIconName };

export type NavGroup = {
  /** Stable React key: `general`, `work` or `restaurant:<id>`. */
  key: string;
  kind: 'general' | 'restaurant' | 'work';
  /** Heading shown above the links; null for the general group. */
  label: string | null;
  /** Set on restaurant groups only: a restaurant the user owns or manages (ACTIVE). */
  restaurantId?: string;
  items: NavItem[];
};

/** The restaurant group the path points into (`/schedule/<id>/…`), matched only against the groups given. */
export function restaurantInPath(groups: readonly NavGroup[], pathname: string | null): string | null {
  if (!pathname) return null;
  const segments = new Set(pathname.split('/').filter(Boolean).map(safeDecode));
  const hit = groups.find((g) => g.kind === 'restaurant' && g.restaurantId && segments.has(g.restaurantId));
  return hit?.restaurantId ?? null;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * With several restaurant groups, keep only the current one when it is known (from the URL); otherwise keep them
 * all, each under its restaurant name. A single restaurant group is always shown. Never adds a group.
 */
export function selectGroups(groups: readonly NavGroup[], currentRestaurantId: string | null | undefined): NavGroup[] {
  const restaurants = groups.filter((g) => g.kind === 'restaurant');
  if (restaurants.length <= 1 || !currentRestaurantId) return [...groups];
  if (!restaurants.some((g) => g.restaurantId === currentRestaurantId)) return [...groups];
  return groups.filter((g) => g.kind !== 'restaurant' || g.restaurantId === currentRestaurantId);
}

/** A link matches its own path and any path below it (`/me` covers `/me/shifts`). */
export function isCurrentPath(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The one current link: the longest href that matches the path (`/schedule/r/gaps` beats `/schedule/r`). */
export function currentHref(groups: readonly NavGroup[], pathname: string | null): string | null {
  let best: string | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      if (isCurrentPath(pathname, item.href) && (best === null || item.href.length > best.length)) best = item.href;
    }
  }
  return best;
}
