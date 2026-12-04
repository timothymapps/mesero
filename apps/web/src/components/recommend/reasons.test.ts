// Coverage of the reason copy against the engine. Node environment: the keys are read from the engine source file.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { esPR } from '@mesero/ui/i18n';
import { describe, expect, it } from 'vitest';
import { reasonLabel } from './labels';

// The reason keys live in the matching engine (packages/matching). Web does not depend on that package, so the keys are
// read from its source: every key in the REASONS block must have a Spanish label, and the dictionary has no extras.
const engineSource = readFileSync(fileURLToPath(new URL('../../../../../packages/matching/src/engine.ts', import.meta.url)), 'utf8');
const reasonsBlock = engineSource.slice(engineSource.indexOf('export const REASONS'), engineSource.indexOf('} as const;'));
const REASON_KEYS = [...reasonsBlock.matchAll(/'(matching.reason.[a-z_]+)'/g)].map((m) => m[1]!);

describe('reason chips copy', () => {
  it('every REASONS value in the engine has a Spanish label', () => {
    expect(REASON_KEYS.length).toBeGreaterThan(0);
    for (const key of REASON_KEYS) {
      expect(reasonLabel(key), key).toBeTruthy();
    }
  });

  it('the dictionary labels exactly the engine keys', () => {
    expect(Object.keys(esPR.recommend.reasons).sort()).toEqual([...REASON_KEYS].sort());
  });

  it('maps the agreed labels', () => {
    expect(reasonLabel('matching.reason.available')).toBe('Disponible');
    expect(reasonLabel('matching.reason.urgent')).toBe('Urgente');
    expect(reasonLabel('matching.reason.top_rated')).toBe('Bien valorado');
    expect(reasonLabel('matching.reason.preferred_town')).toBe('En su pueblo');
  });
});
