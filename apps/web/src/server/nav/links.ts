// Role-based sidebar links (T1206). Owner decision 2026-12-04: the links live in `core.nav_link` and each user
// sees only the rows for their type. This module only decides what to SHOW; it grants nothing. Every page keeps
// its own requireUser / requireMembership / requireOwner check.
//
// User types (all read from Core, every request, ACTIVE memberships only):
//   OWNER    an ACTIVE OWNER or MANAGER membership (links are per restaurant; `owner_only` rows need OWNER).
//   EMPLOYEE an ACTIVE STAFF membership.
//   WORKER   a gig worker. The worker profile lives in Marketplace, so Core uses its own signals instead of a
//            cross-service call on every page: the user has no ACTIVE OWNER/MANAGER membership (a signed-in user
//            who does not run a restaurant is here to work), or Core has evidence of gig work: a BOOKING contact
//            grant naming them (a confirmed marketplace match) or a worker photo they uploaded.
//   ANY      every signed-in user.
import { esPR } from '@mesero/ui/i18n';
import type { NavAudience, NavScope, PrismaClient, Role } from '../../generated/prisma/client';
import type { NavGroup, NavItem } from '../../components/Layout/nav-groups';
import { selectGroups } from '../../components/Layout/nav-groups';
import { isNavIcon } from '../../components/Layout/nav-icons';

export const RESTAURANT_PLACEHOLDER = '{restaurantId}';

/** Feature flags a row may name. A row naming any other flag is hidden (and logged). */
export const NAV_FLAGS = ['SUBSCRIPTION_REQUIRED'] as const;
export type NavFlag = (typeof NAV_FLAGS)[number];
export type NavFlags = Record<NavFlag, boolean>;

export type NavDb = Pick<PrismaClient, 'membership' | 'navLink' | 'contactGrant' | 'storedImage'>;

export interface NavOptions {
  flags: NavFlags;
  /** The restaurant in the URL, if known. Ignored unless the user owns or manages it. */
  currentRestaurantId?: string | null;
  log?: (message: string) => void;
}

type Row = {
  id: string;
  audience: NavAudience;
  scope: NavScope;
  labelKey: string;
  href: string;
  icon: string;
  sortOrder: number;
  featureFlag: string | null;
  ownerOnly: boolean;
};

/** Resolves an es-PR key path (`nav.links.schedule`) to its string, or null when it is not a string leaf. */
export function labelFor(key: string): string | null {
  let node: unknown = esPR;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, part)) return null;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' && node.trim() !== '' ? node : null;
}

/** Same rule as the migration's CHECK, re-applied so a hand-edited row can never produce an external link. */
export function isInternalHref(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//') && !href.includes('\\') && !href.includes('://');
}

const warned = new Set<string>();
function warnOnce(log: (message: string) => void, rowId: string, reason: string) {
  const key = `${rowId}:${reason}`;
  if (warned.has(key)) return;
  warned.add(key);
  log(`[nav] skipped nav_link ${rowId}: ${reason}`);
}

/** Test hook: forget which rows were already logged. */
export function resetNavWarnings() {
  warned.clear();
}

function isFlag(name: string): name is NavFlag {
  return (NAV_FLAGS as readonly string[]).includes(name);
}

/** Why a row cannot be shown, or null when it is valid and enabled by its flag. */
function rejection(row: Row): string | null {
  if (labelFor(row.labelKey) === null) return `unknown label_key ${row.labelKey}`;
  if (!isNavIcon(row.icon)) return `icon not in allow-list ${row.icon}`;
  if (!isInternalHref(row.href)) return 'href is not an internal path';
  const placeholder = row.href.includes(RESTAURANT_PLACEHOLDER);
  if (row.scope === 'RESTAURANT' && (!placeholder || row.audience !== 'OWNER')) return 'bad restaurant link';
  if (row.scope === 'GLOBAL' && row.href.includes('{')) return 'placeholder in a global link';
  if (row.featureFlag !== null && !isFlag(row.featureFlag)) return `unknown feature_flag ${row.featureFlag}`;
  return null;
}

function flagOn(row: Row, flags: NavFlags): boolean {
  return row.featureFlag === null || (isFlag(row.featureFlag) && flags[row.featureFlag]);
}

function item(row: Row, href: string): NavItem {
  // rejection() already proved the label and icon exist.
  return { href, label: labelFor(row.labelKey) as string, icon: row.icon as NavItem['icon'] };
}

/** Keeps the first row per href (rows arrive sorted), so a link in two audiences shows once. */
function uniqueByHref(items: NavItem[]): NavItem[] {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.href) ? false : (seen.add(i.href), true)));
}

/** Which audiences the user belongs to, from Core only. */
export async function audiencesFor(prisma: NavDb, userId: string) {
  const memberships = await prisma.membership.findMany({
    where: { userId, status: 'ACTIVE' },
    select: { role: true, restaurantId: true, restaurant: { select: { name: true } } },
  });
  const managed = memberships
    .filter((m) => m.role === 'OWNER' || m.role === 'MANAGER')
    .map((m) => ({ restaurantId: m.restaurantId, name: m.restaurant.name, role: m.role as Role }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es') || a.restaurantId.localeCompare(b.restaurantId));
  const isEmployee = memberships.some((m) => m.role === 'STAFF');

  let isWorker = managed.length === 0;
  if (!isWorker) {
    const [booking, photo] = await Promise.all([
      prisma.contactGrant.findFirst({ where: { workerUserId: userId, reason: 'BOOKING' }, select: { id: true } }),
      prisma.storedImage.findFirst({ where: { kind: 'PHOTO', subjectId: userId }, select: { id: true } }),
    ]);
    isWorker = booking !== null || photo !== null;
  }

  const audiences: NavAudience[] = ['ANY'];
  if (managed.length > 0) audiences.push('OWNER');
  if (isEmployee) audiences.push('EMPLOYEE');
  if (isWorker) audiences.push('WORKER');
  return { audiences, managed, isOwnerOfAny: managed.some((m) => m.role === 'OWNER') };
}

/**
 * The sidebar for `userId`: a general group (ANY and global owner links), one group per restaurant the user owns
 * or manages, and "Mi trabajo" (employee and worker links, each href once). `{restaurantId}` is only ever filled
 * with one of those restaurants. With several restaurants, `currentRestaurantId` (when it is one of them) narrows
 * the restaurant groups to that one; the client does the same from the pathname.
 */
export async function resolveNav(prisma: NavDb, userId: string, opts: NavOptions): Promise<NavGroup[]> {
  const log = opts.log ?? ((message: string) => console.warn(message));
  const { audiences, managed, isOwnerOfAny } = await audiencesFor(prisma, userId);

  const rows: Row[] = await prisma.navLink.findMany({
    where: { enabled: true, audience: { in: audiences } },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      audience: true,
      scope: true,
      labelKey: true,
      href: true,
      icon: true,
      sortOrder: true,
      featureFlag: true,
      ownerOnly: true,
    },
  });

  const usable = rows.filter((row) => {
    const reason = rejection(row);
    if (reason) warnOnce(log, row.id, reason);
    return reason === null && flagOn(row, opts.flags);
  });

  const general = usable
    .filter((r) => r.scope === 'GLOBAL' && (r.audience === 'ANY' || r.audience === 'OWNER'))
    .filter((r) => !r.ownerOnly || isOwnerOfAny)
    .map((r) => item(r, r.href));

  const restaurantRows = usable.filter((r) => r.scope === 'RESTAURANT' && r.audience === 'OWNER');
  const restaurantGroups: NavGroup[] = managed.map((m) => ({
    key: `restaurant:${m.restaurantId}`,
    kind: 'restaurant',
    label: esPR.nav.groups.restaurant.replace('{name}', m.name),
    restaurantId: m.restaurantId,
    items: restaurantRows
      .filter((r) => !r.ownerOnly || m.role === 'OWNER')
      .map((r) => item(r, r.href.split(RESTAURANT_PLACEHOLDER).join(encodeURIComponent(m.restaurantId)))),
  }));

  const work = uniqueByHref(
    usable.filter((r) => r.scope === 'GLOBAL' && (r.audience === 'EMPLOYEE' || r.audience === 'WORKER')).map((r) => item(r, r.href)),
  );

  const groups: NavGroup[] = [
    { key: 'general', kind: 'general', label: null, items: uniqueByHref(general) },
    ...restaurantGroups,
    { key: 'work', kind: 'work', label: esPR.nav.groups.work, items: work },
  ];
  return selectGroups(
    groups.filter((g) => g.items.length > 0),
    opts.currentRestaurantId,
  );
}
