import { describe, expect, it } from 'vitest';
import { labelOrder } from '../src/core/model/label-order';
import type { Build, MeshInfo } from '../src/core/model/types';

const at = (x: number, y: number) => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; m[12] = x; m[13] = y; return m; };
const info = { bounds: { min: [-5, -5, 0], max: [5, 5, 10] } } as unknown as MeshInfo;
const build = (pos: Record<string, [number, number]>) => ({
  parts: { p: { id: 'p', meshId: 'm' } },
  instances: Object.fromEntries(Object.entries(pos).map(([id, [x, y]]) => [id, { id, partId: 'p', transform: at(x, y) }])),
}) as unknown as Build;

describe('labelOrder', () => {
  it('numbers the front row left to right, then the next row', () => {
    const b = build({ a: [20, 0], b: [-20, 30], c: [-20, 1.5], d: [0, 31] });
    expect(labelOrder(b, ['a', 'b', 'c', 'd'], 'position', () => info)).toEqual(['c', 'a', 'b', 'd']);
  });
  it('keeps the selection order when asked', () => {
    const b = build({ a: [20, 0], b: [-20, 0] });
    expect(labelOrder(b, ['a', 'b'], 'selection', () => info)).toEqual(['a', 'b']);
  });
  it('defaults to position', () => {
    const b = build({ a: [20, 0], b: [-20, 0] });
    expect(labelOrder(b, ['a', 'b'], undefined, () => info)).toEqual(['b', 'a']);
  });
});
