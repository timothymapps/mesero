// Every array a caller can send must be bounded (security review F2: zod's memory-exhaustion advisory concerns
// oversized collections). Inputs are the exported *Body, *Query and *Input schemas.
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import * as all from './index';

type Def = { type: string; checks?: { _zod: { def: { check: string } } }[]; [k: string]: unknown };
const defOf = (s: z.ZodType): Def => (s as unknown as { _zod: { def: Def } })._zod.def;
const INNER = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly', 'catch', 'nonoptional']);

/** Paths of arrays without a max-length check, reachable from `schema`. */
export function unboundedArrays(schema: z.ZodType, path: string, out: string[] = [], seen = new Set<z.ZodType>()): string[] {
  if (seen.has(schema)) return out;
  seen.add(schema);
  const def = defOf(schema);
  if (INNER.has(def.type)) return unboundedArrays(def.innerType as z.ZodType, path, out, seen);
  switch (def.type) {
    case 'array': {
      const capped = (def.checks ?? []).some((c) => c._zod.def.check === 'max_length' || c._zod.def.check === 'length_equals');
      if (!capped) out.push(path);
      return unboundedArrays(def.element as z.ZodType, `${path}[]`, out, seen);
    }
    case 'object':
      for (const [k, v] of Object.entries(def.shape as Record<string, z.ZodType>)) unboundedArrays(v, `${path}.${k}`, out, seen);
      return out;
    case 'pipe':
      unboundedArrays(def.in as z.ZodType, path, out, seen);
      return unboundedArrays(def.out as z.ZodType, path, out, seen);
    case 'union':
      for (const o of def.options as z.ZodType[]) unboundedArrays(o, path, out, seen);
      return out;
    case 'intersection':
      unboundedArrays(def.left as z.ZodType, path, out, seen);
      return unboundedArrays(def.right as z.ZodType, path, out, seen);
    case 'record':
      return unboundedArrays(def.valueType as z.ZodType, `${path}{}`, out, seen);
    default:
      return out;
  }
}

const INPUTS = Object.entries(all).filter(([n, v]) => /(Body|Query|Input)$/.test(n) && v instanceof z.ZodType) as [string, z.ZodType][];

describe('input size caps (F2)', () => {
  it('finds the input schemas', () => {
    expect(INPUTS.length).toBeGreaterThan(40);
  });

  it('every array in a request schema has a .max()', () => {
    const offenders = INPUTS.flatMap(([name, s]) => unboundedArrays(s, name));
    expect(offenders).toEqual([]);
  });

  it('the check catches an uncapped array (self-test)', () => {
    expect(unboundedArrays(z.object({ a: z.array(z.string()).max(3), b: z.array(z.string()).optional() }), 'X')).toEqual(['X.b']);
  });
});
