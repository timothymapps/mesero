// Icon allow-list for sidebar links (T1206). `core.nav_link.icon` must name one of these; rows with any other
// icon are dropped by navFor. Add an icon here (and nowhere else) before using it in a row.
import {
  Bell,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Clock,
  HandCoins,
  Inbox,
  Receipt,
  Search,
  Settings,
  Sparkles,
  Store,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export const NAV_ICONS = {
  Bell,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Clock,
  HandCoins,
  Inbox,
  Receipt,
  Search,
  Settings,
  Sparkles,
  Store,
  UserRound,
  Users,
  Wallet,
} as const satisfies Record<string, LucideIcon>;

export type NavIconName = keyof typeof NAV_ICONS;

export function isNavIcon(name: string): name is NavIconName {
  return Object.prototype.hasOwnProperty.call(NAV_ICONS, name);
}
