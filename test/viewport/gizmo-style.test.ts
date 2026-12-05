import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { quietGizmo } from '../../src/viewport/gizmo-style';

type Parts = { gizmo: Record<string, THREE.Object3D>; picker: Record<string, THREE.Object3D> };
const names = (o: THREE.Object3D) => [...new Set(o.children.map((c) => c.name))].sort();

describe('quiet gizmo', () => {
  const tc = new TransformControls(new THREE.PerspectiveCamera());
  quietGizmo(tc);
  const p = (tc as unknown as { _gizmo: Parts })._gizmo;
  it('keeps one arrow per axis and the plate square for move, the axis rings for rotate', () => {
    expect(names(p.gizmo.translate)).toEqual(['X', 'XY', 'Y', 'Z']);
    expect(names(p.picker.translate)).toEqual(['X', 'XY', 'Y', 'Z']);
    expect(p.picker.translate.children.filter((c) => c.name === 'X')).toHaveLength(1);
    expect(names(p.gizmo.rotate).filter((n) => n !== 'AXIS')).toEqual(['X', 'Y', 'Z']);
    expect(names(p.picker.rotate)).toEqual(['X', 'Y', 'Z']);
  });
  it('makes move pickers thin rods that start away from the pivot', () => {
    for (const h of p.picker.translate.children as THREE.Mesh[]) {
      if (h.name === 'XY') continue;
      h.geometry.computeBoundingBox();
      const b = h.geometry.boundingBox!;
      const axis = { X: 'x', Y: 'y', Z: 'z' }[h.name] as 'x' | 'y' | 'z';
      expect(b.min[axis]).toBeGreaterThan(0.15);                    // a press on the pivot is not a handle
      const others = (['x', 'y', 'z'] as const).filter((a) => a !== axis);
      for (const a of others) expect(b.max[a] - b.min[a]).toBeLessThan(0.1);
    }
  });
});
