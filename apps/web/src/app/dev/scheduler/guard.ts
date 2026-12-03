// Dev-only guard for /dev/scheduler. Kept apart from page.tsx: Next only allows route exports from a page module.
export function shouldHideDevPlayground(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'production';
}
