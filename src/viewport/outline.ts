/**
 * Selection outline (docs/design-system.md, "States on parts"): the selected and hovered copies are drawn once more,
 * back faces only, each vertex pushed out along its smooth normal by a fixed number of screen pixels. Where the part
 * covers the hull, nothing shows; around its silhouette a thin rim does. It reuses the part's geometry and
 * detail level (no copy of the mesh), keeps the material and analysis colours underneath, and costs one draw of the
 * outlined copies only. Normals are computed once per mesh in the geometry worker, the first time it is outlined.
 */
import * as THREE from 'three/webgpu';
import { uniform, positionLocal, normalLocal, cameraPosition } from 'three/tsl';
import type { Id } from '../core/model/types';
import { geometryWorker, meshes } from '../geometry/client';

/** Outline width in CSS pixels. */
export const OUTLINE_PX = 2;
/** World millimetres per CSS pixel at distance 1 from the camera, times OUTLINE_PX (set every frame). */
const spread = uniform(0);
export function setOutlineScale(camera: THREE.PerspectiveCamera, viewHeightPx: number) {
  spread.value = OUTLINE_PX * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, viewHeightPx);
}

type Look = 'solid' | 'wireframe' | 'xray';
const MATERIALS: Partial<Record<Look, THREE.MeshBasicNodeMaterial>> = {};
/**
 * One outline material per look for every outline: the colour per copy comes from the instance colour (selected,
 * active, hovered). Wireframe and X-ray show no filled surface in front of the hull, so it draws as wires or
 * see-through there. A material per look keeps each node build (see partMaterial in parts.ts).
 */
export function outlineMaterial(look: Look = 'solid') {
  let m = MATERIALS[look];
  if (m) return m;
  m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  // the instanced position is in world space here (the parts root is at the origin)
  m.positionNode = positionLocal.add(normalLocal.normalize().mul(cameraPosition.sub(positionLocal).length().mul(spread)));
  m.wireframe = look === 'wireframe';
  m.transparent = look === 'xray';
  m.opacity = look === 'xray' ? 0.45 : 1;
  m.depthWrite = look !== 'xray';
  return (MATERIALS[look] = m);
}

const normals = new Map<Id, THREE.BufferAttribute | 'pending'>();
meshes.onRelease((id) => normals.delete(id));
/** The mesh's normal attribute once the worker has made it (undefined until then; `ready` redraws). */
export function outlineNormals(meshId: Id, ready: () => void): THREE.BufferAttribute | undefined {
  const n = normals.get(meshId);
  if (n && n !== 'pending') return n;
  if (!n && typeof Worker !== 'undefined') { // no worker (unit tests): no outline
    normals.set(meshId, 'pending');
    void geometryWorker().vertexNormals(meshId).then((a) => {
      if (normals.get(meshId) !== 'pending') return;
      if (!a) { normals.delete(meshId); return; }
      normals.set(meshId, new THREE.BufferAttribute(a, 3));
      ready();
    }).catch(() => normals.delete(meshId));
  }
  return undefined;
}
