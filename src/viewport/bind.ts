import * as THREE from 'three/webgpu';
import type { Id } from '../core/model/types';
import { scene, type SceneState } from '../core/model/store';
import { effectiveVolume } from '../machines';
import { meshes } from '../geometry/client';
import { instanceBounds, outside } from '../core/model/bounds';
import type { Viewport } from './viewport';
import type { InstanceDraw, PartGpu } from './parts';

const gpuCache = new Map<Id, PartGpu>();
function gpuFor(meshId: Id): PartGpu | undefined {
  let g = gpuCache.get(meshId);
  if (g) return g;
  const b = meshes.buffers(meshId), info = meshes.info(meshId);
  if (!b || !info) return undefined;
  const min = new THREE.Vector3(...info.bounds.min), max = new THREE.Vector3(...info.bounds.max);
  g = { positions: b.positions, lods: b.lods, center: min.clone().add(max).multiplyScalar(0.5), radius: max.distanceTo(min) / 2 };
  gpuCache.set(meshId, g);
  return g;
}

/** Keep the viewport in step with the scene store. Returns an unsubscribe function. */
export function bindViewport(vp: Viewport) {
  let prev: SceneState | undefined;
  let volumeKey = '';
  /** Instance ids whose drawn matrix is overridden by a live preview (gizmo drag). */
  const previews = new Map<Id, THREE.Matrix4>();

  const sync = (s: SceneState) => {
    const vol = effectiveVolume(s.machine, s.build.machineOverrides.buildVolume);
    const key = JSON.stringify([vol.min, vol.max, vol.known]);
    if (key !== volumeKey) { volumeKey = key; vp.setVolume(vol); }
    const sel = new Set(s.selection);
    const byPart = new Map<Id, InstanceDraw[]>();
    for (const inst of Object.values(s.build.instances)) {
      const part = s.build.parts[inst.partId];
      if (!part) continue;
      const matrix = previews.get(inst.id) ?? new THREE.Matrix4().fromArray(inst.transform);
      const b = instanceBounds(meshes.info(part.meshId), new Float32Array(matrix.elements));
      const list = byPart.get(part.id) ?? [];
      list.push({ id: inst.id, matrix, selected: sel.has(inst.id), outside: !!(vol.known && b && outside(b, vol)) });
      byPart.set(part.id, list);
    }
    vp.parts.sync(Object.values(s.build.parts).map((p) => ({ key: p.id, meshId: p.meshId, instances: byPart.get(p.id) ?? [] })), gpuFor);
  };

  const unsub = scene.subscribe((s) => {
    if (prev && s.build === prev.build && s.selection === prev.selection && s.machine === prev.machine) return;
    prev = s;
    sync(s);
  });
  const unMesh = meshes.onChange(() => sync(scene.getState()));
  sync(scene.getState());
  return {
    unbind() { unsub(); unMesh(); },
    setPreview(m: Map<Id, THREE.Matrix4> | undefined) {
      previews.clear();
      if (m) for (const [k, v] of m) previews.set(k, v);
      sync(scene.getState());
    },
  };
}
