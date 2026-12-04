// Traceability for MIGRATION_PLAN Appendix E (T900): every row E<n> must be named by at least one test title in the
// repository. Tests live next to the code they exercise (each service owns its database and fakes); this package
// only checks that none is missing, plus the cross-cutting rows (E25 secrets scan, E22/E23 deployment rows).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SKIP_DIRS = new Set(['node_modules', '.next', '.turbo', 'dist', 'generated', '.git', 'coverage']);

/** Row ids and scenarios from the "E — Acceptance matrix" table. */
export function matrixRows(planMarkdown: string): { id: number; scenario: string }[] {
  const start = planMarkdown.indexOf('## E — Acceptance matrix');
  if (start < 0) throw new Error('Appendix E not found');
  const rest = planMarkdown.slice(start);
  const end = rest.indexOf('\n## ', 5);
  const table = end < 0 ? rest : rest.slice(0, end);
  return [...table.matchAll(/^\| E(\d+) \| ([^|]+) \|/gm)].map((m) => ({ id: Number(m[1]), scenario: m[2]!.trim() }));
}

export function testFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...testFiles(p));
    else if (/\.(test|spec)\.tsx?$/.test(e.name)) out.push(p); // .spec = Playwright
  }
  return out;
}

/** Titles of it/test/describe/run calls (including .skip/.each variants). */
export function testTitles(source: string): string[] {
  const re = /\b(?:it|test|describe|run)(?:\.(?:skip|only|todo|each\([^)]*\)))?\(\s*(['"`])((?:\.|(?!\1).)*)\1/g;
  return [...source.matchAll(re)].map((m) => m[2]!);
}

/** E-row ids mentioned in a title: "E7_…", "E24/E26: …", "properties (E20)". Not "E2" inside "E24". */
export function rowsIn(title: string): number[] {
  return [...title.matchAll(/(?<![A-Za-z0-9])E(\d{1,2})(?!\d)/g)].map((m) => Number(m[1]));
}

export function coverage(files: string[]): Map<number, string[]> {
  const byRow = new Map<number, string[]>();
  for (const f of files) {
    for (const title of testTitles(readFileSync(f, 'utf8'))) {
      for (const n of rowsIn(title)) byRow.set(n, [...(byRow.get(n) ?? []), f]);
    }
  }
  return byRow;
}
