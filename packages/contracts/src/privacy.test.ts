import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { ENUMS, EVENT_PAYLOADS, PHONE_ALLOWED_RESPONSES, RESPONSE_SCHEMAS } from './index';
import * as all from './index';

type Hit = { path: string; isBoolean: boolean };

type Def = { type: string; [k: string]: unknown };
const defOf = (schema: z.ZodType): Def => (schema as unknown as { _zod: { def: Def } })._zod.def;
/** Wrappers that hold one inner schema in `def.innerType` (zod 4). */
const WRAPPERS = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly', 'catch', 'nonoptional']);

/** Collects every object key (with its path) reachable in a zod 4 schema. */
function walk(schema: z.ZodType, path: string, out: Hit[], seen = new Set<z.ZodType>()): void {
  if (seen.has(schema)) return;
  seen.add(schema);
  const def = defOf(schema);
  if (WRAPPERS.has(def.type)) return walk(def.innerType as z.ZodType, path, out, seen);
  switch (def.type) {
    case 'object': {
      for (const [k, v] of Object.entries(def.shape as Record<string, z.ZodType>)) {
        let inner = v;
        while (WRAPPERS.has(defOf(inner).type)) inner = defOf(inner).innerType as z.ZodType;
        out.push({ path: `${path}.${k}`, isBoolean: defOf(inner).type === 'boolean' });
        walk(v, `${path}.${k}`, out, seen);
      }
      return;
    }
    case 'array':
      return walk(def.element as z.ZodType, `${path}[]`, out, seen);
    case 'pipe':
      walk(def.in as z.ZodType, path, out, seen);
      return walk(def.out as z.ZodType, path, out, seen);
    case 'union':
      for (const o of def.options as z.ZodType[]) walk(o, path, out, seen);
      return;
    case 'intersection':
      walk(def.left as z.ZodType, path, out, seen);
      return walk(def.right as z.ZodType, path, out, seen);
    case 'record':
      return walk(def.valueType as z.ZodType, `${path}{}`, out, seen);
    case 'lazy':
      return walk((def.getter as () => z.ZodType)(), path, out, seen);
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
    const missing = exportedDtos.filter((n) => !registered.has((all as Record<string, unknown>)[n] as z.ZodType));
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

  it('the walker sees through zod 4 wrappers, pipes, unions and records (self-test)', () => {
    // A fresh leaf per slot: the walker visits each schema object once (shared sub-schemas report one path).
    const leaf = () => z.object({ phoneE164: z.string() });
    const schema = z.object({
      a: leaf().nullable(),
      b: leaf().optional(),
      c: leaf().default({ phoneE164: '+1' }),
      d: z.preprocess((x) => x, leaf().transform((x) => x)),
      e: z.union([z.string(), leaf()]),
      f: z.record(z.string(), leaf()),
      g: leaf().refine(() => true),
      h: z.object({ phoneVerified: z.boolean().optional() }),
    });
    const hits: Hit[] = [];
    walk(schema, 'X', hits);
    const phone = hits.filter((h) => h.path.endsWith('.phoneE164') && !h.isBoolean).map((h) => h.path);
    expect(phone).toEqual(['X.a.phoneE164', 'X.b.phoneE164', 'X.c.phoneE164', 'X.d.phoneE164', 'X.e.phoneE164', 'X.f{}.phoneE164', 'X.g.phoneE164']);
    expect(hits.find((h) => h.path === 'X.h.phoneVerified')?.isBoolean).toBe(true);
  });

  it('the walker finds the phone in the one allowed response (real-schema control)', () => {
    const hits: Hit[] = [];
    walk(all.ContactRevealDto, 'ContactRevealDto', hits);
    expect(hits.some((h) => /phone/i.test(h.path) && !h.isBoolean)).toBe(true);
  });

  it('no response contains addressLine', () => {
    for (const [name, schema] of Object.entries(RESPONSE_SCHEMAS)) {
      const hits: Hit[] = [];
      walk(schema, name, hits);
      expect(hits.filter((h) => /addressLine/i.test(h.path))).toEqual([]);
    }
  });
});

/**
 * T1500: the restaurant's street address and pin are private like the phone. They are read only through Core's
 * revealLocation and shown in Core's own pages; no response DTO and no event payload may carry them.
 */
const LOCATION_KEY = /^(address(Line\d?)?|street\w*|zip(Code)?|postalCode|lat(itude)?|lng|lon(gitude)?|coordinates?|geo\w*)$/i;

describe('privacy: no restaurant location in responses or events (T1500)', () => {
  const offenders = (schemas: Record<string, z.ZodType>) => {
    const out: string[] = [];
    for (const [name, schema] of Object.entries(schemas)) {
      const hits: Hit[] = [];
      walk(schema, name, hits);
      for (const h of hits) if (LOCATION_KEY.test(h.path.split('.').pop()!.replace(/\[\]|\{\}/g, ''))) out.push(h.path);
    }
    return out;
  };

  it('E42 no response DTO has an address, ZIP or lat/lng key', () => {
    expect(offenders(RESPONSE_SCHEMAS as unknown as Record<string, z.ZodType>)).toEqual([]);
  });

  it('E42 no event payload has an address, ZIP or lat/lng key', () => {
    expect(offenders(EVENT_PAYLOADS as unknown as Record<string, z.ZodType>)).toEqual([]);
  });

  it('the location walker would catch them (self-test)', () => {
    const leaky = z.object({ restaurant: z.object({ addressLine2: z.string(), zipCode: z.string(), latitude: z.number(), lng: z.number() }) });
    expect(offenders({ X: leaky })).toEqual(['X.restaurant.addressLine2', 'X.restaurant.zipCode', 'X.restaurant.latitude', 'X.restaurant.lng']);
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
      const exported = (ENUMS as unknown as Record<string, z.ZodEnum>)[name];
      expect(exported, `missing enum ${name}`).toBeDefined();
      expect(exported!.options, name).toEqual(values);
    }
  });

  it('no exported enum is undocumented', () => {
    expect(Object.keys(ENUMS).filter((k) => !docEnums.has(k))).toEqual([]);
  });
});
