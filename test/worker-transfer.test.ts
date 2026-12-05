/**
 * The geometry worker builds every transfer list by hand. A buffer missing from the list is silently
 * copied (structured clone), a repeated one throws, and a canonical buffer in the list would be
 * detached from the worker's own store. This runs the worker API in-process with comlink stubbed
 * and checks each result's transfer list against the buffers it actually holds.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const lists = new WeakMap<object, Transferable[]>();
let api: Record<string, (...a: never[]) => unknown> = {};
vi.mock('comlink', async (orig) => ({
  ...(await orig<typeof import('comlink')>()),
  expose: (a: typeof api) => { api = a; },
  transfer: <T extends object>(obj: T, list: Transferable[]) => { lists.set(obj, list); return obj; },
  proxy: <T>(x: T) => x,
}));
await import('../src/geometry/worker');

/** Every ArrayBuffer under a value (typed arrays, nested objects and arrays). */
function buffersIn(v: unknown, out = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (!v || typeof v !== 'object') return out;
  if (ArrayBuffer.isView(v)) { out.add(v.buffer as ArrayBuffer); return out; }
  if (v instanceof ArrayBuffer) { out.add(v); return out; }
  for (const x of Object.values(v)) buffersIn(x, out);
  return out;
}

/** Transfer the result the way postMessage would, then check the worker still has its own mesh. */
async function checkTransfer(result: unknown, stillUsable?: string) {
  const list = (lists.get(result as object) ?? []) as ArrayBuffer[];
  const held = buffersIn(result);
  expect(new Set(list).size, 'a buffer is listed twice').toBe(list.length);
  expect([...held].filter((b) => !list.includes(b)).length, 'buffers that would be copied, not transferred').toBe(0);
  structuredClone(result, { transfer: list });
  if (stillUsable) {
    const b = await (api.worldBounds as (id: string, m: number[]) => unknown)(stillUsable as never, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as never) as { max: number[] };
    expect(Number.isFinite(b.max[2]), 'the worker’s canonical mesh was detached').toBe(true);
  }
}

const file = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const call = <T>(name: string, ...args: unknown[]) => (api[name] as (...a: unknown[]) => Promise<T>)(...args);

describe('geometry worker transfer lists', () => {
  it('import, inspect, heat textures, scale, cut, repair, cross-sections and export transfer exactly their own buffers', async () => {
    const imp = await call<{ parts: { meshId: string }[] }>('importFile', file('broken_Bracket_holes.stl'), 'broken_Bracket_holes.stl');
    const id = imp.parts[0].meshId;
    await checkTransfer(imp, id);
    await checkTransfer(await call('inspect', id), id);
    await checkTransfer(await call('heatTextures', id), id);
    await checkTransfer(await call('scale', id, [2, 1, 1]), id);
    const clean = await call<{ parts: { meshId: string }[] }>('importFile', file('Knob.stl'), 'Knob.stl');
    await checkTransfer(await call('cut', clean.parts[0].meshId, 'z', 5), clean.parts[0].meshId);
    await checkTransfer(await call('repair', id), id);
    await checkTransfer(await call('crossSections', [{ id: 'a', meshId: id, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }], 1), id);
    await checkTransfer(await call('export3mf', { parts: [{ name: 'p', meshId: id }], items: [{ part: 0, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }], metadata: {} }), id);
  });
});
