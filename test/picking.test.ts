/** Which copy a click picks (viewport/parts.ts PartLayer.pick), without a GPU. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PartLayer, type PartGpu } from '../src/viewport/parts';

/** A closed 10 mm cube centred on the origin, outward faces, one detail level. */
function cube(): PartGpu {
  const g = new THREE.BoxGeometry(10, 10, 10);
  const positions = new Float32Array(g.getAttribute('position').array);
  const lods = [new Uint32Array(g.getIndex()!.array)];
  return { positions, lods, center: new THREE.Vector3(), radius: Math.sqrt(75) };
}
const at = (x: number, y = 0, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z);
const draw = (id: string, m: THREE.Matrix4) => ({ id, matrix: m, selected: false, outside: false });

// camera on −Y looking along +Y: "front" is the smaller y
const cam = new THREE.PerspectiveCamera(35, 1, 1, 1e5);
cam.position.set(0, -200, 0);
cam.lookAt(0, 0, 0);
cam.updateMatrixWorld();

function layerWith(copies: { id: string; m: THREE.Matrix4 }[]) {
  const layer = new PartLayer(() => {});
  const g = cube();
  layer.sync([{ key: 'p', meshId: 'm', instances: copies.map((c) => draw(c.id, c.m)) }], () => g);
  layer.update(cam, 900, false);
  return layer;
}
const centreRay = () => { const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(0, 0), cam); return r; };

describe('picking', () => {
  it('lists every copy under the pointer, nearest first', () => {
    const layer = layerWith([{ id: 'back', m: at(0, 30) }, { id: 'front', m: at(0, -30) }]);
    expect(layer.pick(centreRay())).toEqual(['front', 'back']);
  });

  it('follows copies after they move (no stale bounds)', () => {
    const layer = layerWith([{ id: 'back', m: at(0, 30) }, { id: 'front', m: at(0, -30) }]);
    expect(layer.pick(centreRay())[0]).toBe('front');
    const g = cube();
    layer.sync([{ key: 'p', meshId: 'm', instances: [draw('back', at(0, 30)), draw('front', at(200, -30))] }], () => g);
    layer.update(cam, 900, false);
    expect(layer.pick(centreRay())).toEqual(['back']);
  });

  it('a copy cut open by the section is picked on its cap, not the copy behind it', () => {
    const layer = layerWith([{ id: 'back', m: at(0, 30) }, { id: 'front', m: at(0, -30) }]);
    // keep y ≥ −30: the front copy's near half is cut away, you look at its inside
    layer.setSection({ planes: [new THREE.Plane(new THREE.Vector3(0, 1, 0), 30)], intersect: false });
    layer.update(cam, 900, false);
    expect(layer.pick(centreRay())).toEqual(['front', 'back']);
  });

  it('skips copies the section removes entirely', () => {
    const layer = layerWith([{ id: 'back', m: at(0, 30) }, { id: 'front', m: at(0, -30) }]);
    layer.setSection({ planes: [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)], intersect: false }); // keep y ≥ 0
    layer.update(cam, 900, false);
    expect(layer.pick(centreRay())).toEqual(['back']);
  });

  it('never picks a mesh that is not drawn', () => {
    const layer = layerWith([{ id: 'front', m: at(0, -30) }, { id: 'back', m: at(0, 30) }]);
    // three raycasts invisible objects too; a hidden mesh (e.g. the heatmap after leaving that mode) must not count
    for (const o of layer.root.children) o.visible = false;
    expect(layer.pick(centreRay())).toEqual([]);
  });
});
