import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { sectionClip, type SectionSpec, type SectionMode } from '../src/viewport/section';

/** Whether a point is hidden, the way three.js clips: union of planes, or only where all clip when `intersect`. */
function hidden(spec: SectionSpec, p: [number, number, number]) {
  const c = sectionClip(spec)!;
  const out = c.planes.map((pl) => pl.distanceToPoint(new THREE.Vector3(...p)) < 0);
  return c.intersect ? out.every(Boolean) : out.some(Boolean);
}
const spec = (mode: SectionMode, flipX = false): SectionSpec => ({
  mode, thickness: 2,
  axes: { x: { on: true, pos: 0, flip: flipX }, y: { on: false, pos: 0, flip: false }, z: { on: true, pos: 50, flip: false } },
});

describe('section planes combine', () => {
  it('cut (default): every active plane cuts, the planes keep the box they enclose', () => {
    const s = spec('cut');
    expect(hidden(s, [10, 0, 10])).toBe(true);    // past X only
    expect(hidden(s, [-10, 0, 60])).toBe(true);   // above Z only
    expect(hidden(s, [10, 0, 60])).toBe(true);    // past both
    expect(hidden(s, [-10, 0, 10])).toBe(false);  // inside the box
  });
  it('flip moves a plane\'s cut to its other side', () => {
    const s = spec('cut', true);
    expect(hidden(s, [-10, 0, 10])).toBe(true);
    expect(hidden(s, [10, 0, 10])).toBe(false);
  });
  it('corner: only the region past every plane is removed', () => {
    const s = spec('corner');
    expect(hidden(s, [10, 0, 60])).toBe(true);
    expect(hidden(s, [10, 0, 10])).toBe(false);
    expect(hidden(s, [-10, 0, 60])).toBe(false);
  });
  it('one plane: cut and corner are the same', () => {
    for (const mode of ['cut', 'corner'] as const) {
      const s = spec(mode); s.axes.x.on = false;
      expect(hidden(s, [0, 0, 60])).toBe(true);
      expect(hidden(s, [0, 0, 40])).toBe(false);
    }
  });
});
