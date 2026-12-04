import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { coverage, matrixRows, rowsIn, testFiles, testTitles } from './matrix';

const root = fileURLToPath(new URL('../../../', import.meta.url));

describe('Appendix E traceability (T900)', () => {
  it('parses titles and row ids without false matches', () => {
    expect(testTitles(`it('E7_rate_limited', () => {}); describe("properties (E20)", () => {}); it.skip(\`E22 kill\`, () => {});`)).toEqual([
      'E7_rate_limited',
      'properties (E20)',
      'E22 kill',
    ]);
    expect(rowsIn('E24/E26: fee off')).toEqual([24, 26]);
    expect(rowsIn('ME2 E21_ok')).toEqual([21]); // not 2, and not from ME2
  });

  it('every Appendix E row is named by at least one test', () => {
    const rows = matrixRows(readFileSync(`${root}MIGRATION_PLAN.md`, 'utf8'));
    expect(rows.map((r) => r.id)).toEqual(rows.map((_, i) => i + 1)); // E1..En, none skipped
    const files = [...testFiles(`${root}apps`), ...testFiles(`${root}packages`), ...testFiles(`${root}tests`)];
    const covered = coverage(files);
    const missing = rows.filter((r) => !covered.has(r.id)).map((r) => `E${r.id} ${r.scenario}`);
    expect(missing).toEqual([]);
  });
});
