/** Which copy a click picks (viewport/parts.ts PartLayer.pick), without a GPU. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';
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

  it('picks the same copies with a BVH as without, also rotated and scaled (review N4)', () => {
    const rnd = (() => { let x = 7; return () => ((x = (x * 16807) % 2147483647) / 2147483647); })();
    const copies = Array.from({ length: 12 }, (_, k) => ({ id: `c${k}`, m: new THREE.Matrix4().compose(
      new THREE.Vector3(rnd() * 60 - 30, rnd() * 60 - 30, rnd() * 60 - 30),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6)),
      new THREE.Vector3(0.5 + rnd(), 0.5 + rnd(), 0.5 + rnd())) }));
    const plain = layerWith(copies), fast = layerWith(copies);
    for (const o of fast.root.children) {
      const g = (o as THREE.InstancedMesh).geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH };
      if (g?.index) g.boundsTree ??= new MeshBVH(g, { indirect: true });
    }
    let hit = 0;
    for (let i = 0; i < 300; i++) {
      const r = new THREE.Raycaster();
      r.setFromCamera(new THREE.Vector2(rnd() * 0.6 - 0.3, rnd() * 0.6 - 0.3), cam);
      const a = plain.pick(r), b = fast.pick(r);
      expect(b).toEqual(a);
      if (a.length) hit++;
    }
    expect(hit).toBeGreaterThan(30); // the rays did hit things
  });

  it('hover may test the coarsest detail level while the BVH is not ready', () => {
    // level 0: the whole cube; level 1 (coarsest): only its first two triangles (the +X face)
    const g = cube();
    const gpu: PartGpu = { ...g, lods: [g.lods[0], g.lods[0].slice(0, 6)] };
    const layer = new PartLayer(() => {});
    layer.sync([{ key: 'p', meshId: 'm', instances: [draw('a', at(0, 0))] }], () => gpu);
    layer.forceLevel = 0; // drawn at full detail
    layer.update(cam, 900, false);
    expect(layer.pick(centreRay())).toEqual(['a']);      // exact: the -Y face facing the camera
    expect(layer.pick(centreRay(), true)).toEqual([]);   // coarse: that face is not in the coarsest level
  });
});
