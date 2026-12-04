// Renders docs/env.md from @mesero/env (the source of truth for which project reads which variable).
import { envManifest, SERVICES, type EnvManifestEntry } from '@mesero/env';

const PROJECT = (s: string) => `mesero-${s}`;

export function renderEnvDoc(): string {
  const rows = new Map<string, { entry: EnvManifestEntry; in: Set<string> }>();
  for (const s of SERVICES) {
    for (const e of envManifest(s)) {
      const row = rows.get(e.name) ?? { entry: e, in: new Set<string>() };
      row.in.add(s);
      rows.set(e.name, row);
    }
  }
  const head = `| Variable | ${SERVICES.join(' | ')} | Sensitive | Required | Default |`;
  const sep = `|---|${SERVICES.map(() => ':-:').join('|')}|:-:|---|---|`;
  const body = [...rows.values()].map(({ entry: e, in: used }) => {
    const req = e.required === true ? 'yes' : e.required === false ? '' : `if \`${e.required}\``;
    const marks = SERVICES.map((s) => (used.has(s) ? '●' : '')).join(' | ');
    return `| \`${e.name}\` | ${marks} | ${e.sensitive ? 'yes' : ''} | ${req} | ${e.default !== undefined ? `\`${e.default}\`` : ''} |`;
  });
  return [
    '# Environment variables per Vercel project',
    '',
    '<!-- Generated from packages/env (envManifest). Do not edit by hand:',
    '     UPDATE_ENV_DOC=1 pnpm --filter @mesero/deploy-config test -->',
    '',
    `Projects: ${SERVICES.map((s) => `\`${PROJECT(s)}\` (root \`apps/${s}\`)`).join(', ')}.`,
    'Names only, never values. Meanings and defaults: `docs/plan/env.md`. Set each variable for Production and',
    'Preview separately; mark **Sensitive** ones as Sensitive in Vercel. `SERVICE_NAME` is the app name.',
    '`OUTBOX_DRAIN_SCHEDULE` is read at build time by `vercel.ts` (see `docs/deploy.md`), not by `@mesero/env`.',
    '',
    head,
    sep,
    ...body,
    '',
  ].join('\n');
}
