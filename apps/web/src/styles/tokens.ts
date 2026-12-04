/**
 * Brand tokens (M12, `future design/meseroPR-style-guide-illustrated.md`). The hex values here are the source of
 * truth for the contrast test; `global.css` declares the same colours as shadcn/ui CSS variables (space-separated
 * RGB channels, used as `rgb(var(--x) / <alpha-value>)` by `tailwind.config.ts`). `tokens.test.ts` checks that the
 * two stay in step and that every text/background pair the components use reaches WCAG AA.
 */
export const brand = {
  canvas: '#FFF7EA',
  surface: '#FFFFFF',
  warm: '#F5E9DB',
  ink: '#142747',
  muted: '#525E70',
  divider: '#E5D9CA',
  control: '#81766B',
  flag: '#BF222B',
  flagHover: '#9F1B24',
  cobalt: '#1D46AD',
  cobaltHover: '#163786',
  terracotta: '#C56E55',
} as const;

/** Status pill pairs (style guide table). Keys are the app states they map to (MIGRATION_PLAN M12 intro). */
export const status = {
  open: { bg: '#EAF0FF', fg: '#1D46AD' },
  confirmed: { bg: '#E7F4EC', fg: '#216044' },
  pending: { bg: '#FFF0CF', fg: '#764A0D' },
  cancelled: { bg: '#FBE9E8', fg: '#9B242A' },
} as const;

/** CSS custom property (without `--`) → hex. Mirrors the `:root` block in `global.css`. */
export const cssVariables: Record<string, string> = {
  background: brand.canvas,
  foreground: brand.ink,
  card: brand.surface,
  'card-foreground': brand.ink,
  popover: brand.surface,
  'popover-foreground': brand.ink,
  primary: brand.cobalt,
  'primary-foreground': brand.surface,
  'primary-hover': brand.cobaltHover,
  secondary: brand.warm,
  'secondary-foreground': brand.ink,
  muted: brand.warm,
  'muted-foreground': brand.muted,
  accent: brand.warm,
  'accent-foreground': brand.ink,
  destructive: brand.flag,
  'destructive-foreground': brand.surface,
  'destructive-hover': brand.flagHover,
  marketing: brand.flag,
  'marketing-foreground': brand.surface,
  'marketing-hover': brand.flagHover,
  border: brand.divider,
  input: brand.control,
  ring: brand.cobalt,
  ink: brand.ink,
  terracotta: brand.terracotta,
  'status-open': status.open.bg,
  'status-open-foreground': status.open.fg,
  'status-confirmed': status.confirmed.bg,
  'status-confirmed-foreground': status.confirmed.fg,
  'status-pending': status.pending.bg,
  'status-pending-foreground': status.pending.fg,
  'status-cancelled': status.cancelled.bg,
  'status-cancelled-foreground': status.cancelled.fg,
};

/** `#RRGGBB` → `R G B`, the format the CSS variables use. */
export function hexToChannels(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}
