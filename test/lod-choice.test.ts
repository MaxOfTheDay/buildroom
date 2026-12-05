/** Which detail level each copy is drawn at (viewport/parts.ts), without a GPU. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PartLayer, type PartGpu } from '../src/viewport/parts';

function gpu(): PartGpu {
  // a 100 mm part with three levels (full, 25%, 6%); only counts matter here
  const positions = new Float32Array(300);
  return { positions, lods: [new Uint32Array(3000), new Uint32Array(750), new Uint32Array(180)], center: new THREE.Vector3(0, 0, 50), radius: 50 };
}
const at = (x: number) => new THREE.Matrix4().makeTranslation(x, 0, 0);

function scene(camDist: number, opts: { selected?: boolean; interacting?: boolean; force?: number } = {}) {
  const layer = new PartLayer(() => {});
  layer.forceLevel = opts.force;
  layer.sync([{ key: 'p', meshId: 'm', instances: [{ id: 'a', matrix: at(0), selected: !!opts.selected, outside: false }] }], () => gpu());
  const cam = new THREE.PerspectiveCamera(35, 1, 1, 1e5);
  cam.position.set(0, -camDist, 50);
  cam.lookAt(0, 0, 50);
  layer.update(cam, 900, !!opts.interacting);
  return layer.drawnTriangles;
}

describe('per-copy level of detail', () => {
  it('draws near copies in full and far copies coarser', () => {
    expect(scene(300)).toBe(1000);        // large on screen: full detail
    expect(scene(2000)).toBe(250);        // mid-size: 25%
    expect(scene(40000)).toBe(60);        // tiny: 6%
  });
  it('keeps selected copies at full detail at any distance', () => {
    expect(scene(40000, { selected: true })).toBe(1000);
  });
  it('drops detail sooner only while interacting', () => {
    expect(scene(500)).toBe(1000);
    expect(scene(500, { interacting: true })).toBe(250);
  });
  it('honours a forced level (benchmark)', () => {
    expect(scene(300, { force: 2 })).toBe(60);
  });
});
