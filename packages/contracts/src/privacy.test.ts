import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { ENUMS, PHONE_ALLOWED_RESPONSES, RESPONSE_SCHEMAS } from './index';
import * as all from './index';

type Hit = { path: string; isBoolean: boolean };

/** Collects every object key (with its path) reachable in a zod schema. */
function walk(schema: z.ZodTypeAny, path: string, out: Hit[], seen = new Set<z.ZodTypeAny>()): void {
  if (seen.has(schema)) return;
  seen.add(schema);
  const def = schema._def as Record<string, unknown> & { typeName: string };
  switch (def.typeName) {
    case 'ZodObject': {
      const shape = (schema as z.AnyZodObject).shape as Record<string, z.ZodTypeAny>;
      for (const [k, v] of Object.entries(shape)) {
        let inner = v;
        while (inner instanceof z.ZodOptional || inner instanceof z.ZodNullable || inner instanceof z.ZodDefault) {
          inner = inner instanceof z.ZodDefault ? inner._def.innerType : inner.unwrap();
        }
        out.push({ path: `${path}.${k}`, isBoolean: inner instanceof z.ZodBoolean });
        walk(v, `${path}.${k}`, out, seen);
      }
      return;
    }
    case 'ZodArray':
      return walk((schema as z.ZodArray<z.ZodTypeAny>).element, `${path}[]`, out, seen);
    case 'ZodOptional':
    case 'ZodNullable':
      return walk((schema as z.ZodOptional<z.ZodTypeAny>).unwrap(), path, out, seen);
    case 'ZodDefault':
      return walk(def.innerType as z.ZodTypeAny, path, out, seen);
    case 'ZodEffects':
      return walk(def.schema as z.ZodTypeAny, path, out, seen);
    case 'ZodPipeline':
      walk(def.in as z.ZodTypeAny, path, out, seen);
      return walk(def.out as z.ZodTypeAny, path, out, seen);
    case 'ZodUnion':
    case 'ZodDiscriminatedUnion':
      for (const o of def.options as z.ZodTypeAny[]) walk(o, path, out, seen);
      return;
    case 'ZodRecord':
      return walk(def.valueType as z.ZodTypeAny, `${path}{}`, out, seen);
    default:
      return;
  }
}

describe('privacy: no phone numbers in responses', () => {
  it('registry covers every exported *Dto schema', () => {
    const exportedDtos = Object.entries(all)
      .filter(([name, v]) => name.endsWith('Dto') && v instanceof z.ZodType)
      .map(([name]) => name);
    const registered = new Set(Object.values(RESPONSE_SCHEMAS));
    const missing = exportedDtos.filter((n) => !registered.has((all as Record<string, unknown>)[n] as z.ZodTypeAny));
    expect(missing).toEqual([]);
  });

  it('no response key matches /phone/i except ContactRevealDto (boolean flags such as phoneVerified are allowed)', () => {
    const offenders: string[] = [];
    for (const [name, schema] of Object.entries(RESPONSE_SCHEMAS)) {
      if (PHONE_ALLOWED_RESPONSES.includes(name)) continue;
      const hits: Hit[] = [];
      walk(schema, name, hits);
      for (const h of hits) if (/phone/i.test(h.path.split('.').pop() ?? '') && !h.isBoolean) offenders.push(h.path);
    }
    expect(offenders).toEqual([]);
  });

  it('the walker would catch a phone field (self-test)', () => {
    const hits: Hit[] = [];
    walk(z.object({ items: z.array(z.object({ worker: z.object({ phoneE164: z.string() }) })) }), 'X', hits);
    expect(hits.some((h) => h.path === 'X.items[].worker.phoneE164' && !h.isBoolean)).toBe(true);
  });

  it('no response contains addressLine', () => {
    for (const [name, schema] of Object.entries(RESPONSE_SCHEMAS)) {
      const hits: Hit[] = [];
      walk(schema, name, hits);
      expect(hits.filter((h) => /addressLine/i.test(h.path))).toEqual([]);
    }
  });
});

describe('enum parity with docs/plan/schemas.md', () => {
  const md = readFileSync(fileURLToPath(new URL('../../../docs/plan/schemas.md', import.meta.url)), 'utf8');
  const docEnums = new Map<string, string[]>();
  for (const m of md.matchAll(/^enum\s+(\w+)\s*\{([^}]*)\}/gm)) {
    const values = m[2]!.trim().split(/\s+/);
    const prev = docEnums.get(m[1]!);
    if (prev) expect(values, `${m[1]} differs between schemas`).toEqual(prev);
    docEnums.set(m[1]!, values);
  }

  it('every documented enum is exported with identical values', () => {
    expect(docEnums.size).toBeGreaterThan(15);
    for (const [name, values] of docEnums) {
      const exported = (ENUMS as Record<string, z.ZodEnum<[string, ...string[]]>>)[name];
      expect(exported, `missing enum ${name}`).toBeDefined();
      expect(exported!.options, name).toEqual(values);
    }
  });

  it('no exported enum is undocumented', () => {
    expect(Object.keys(ENUMS).filter((k) => !docEnums.has(k))).toEqual([]);
  });
});
