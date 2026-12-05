/**
 * Wall-thickness heatmap geometry: a triangle-soup copy of the mesh (from the worker) with
 * per-vertex colours, filled in chunk by chunk as thickness results stream in.
 */
import * as THREE from 'three/webgpu';
import type { Id } from '../core/model/types';
import { geometryWorker, meshes } from '../geometry/client';
import { getInspection } from '../core/issues/store';
import { onThicknessChunk } from '../core/issues/thickness';

const THIN = new THREE.Color('#e8452c'), OK_LO = new THREE.Color('#f7e463'), OK_HI = new THREE.Color('#4fc1c6'), UNKNOWN = new THREE.Color('#5e6676');
export const HEAT_LEGEND = { thin: '#e8452c', lo: '#f7e463', hi: '#4fc1c6', unknown: '#5e6676' };

export function heatColor(d: number, minWall: number, out: THREE.Color) {
  if (Number.isNaN(d)) return out.copy(UNKNOWN);
  if (d < minWall) return out.copy(THIN);
  const t = Math.min(1, (d - minWall) / (2 * minWall));
  return out.copy(OK_LO).lerp(OK_HI, t);
}

interface Heat { geometry?: THREE.BufferGeometry; colors?: THREE.BufferAttribute; loading?: Promise<void> }
const heats = new Map<Id, Heat>();
meshes.onRelease((id) => { heats.get(id)?.geometry?.dispose(); heats.delete(id); });
let invalidate = () => {};

function paint(h: Heat, from: number, values: ArrayLike<number>, minWall: number) {
  if (!h.colors) return;
  const c = new THREE.Color(), arr = h.colors.array as Uint8Array;
  for (let i = 0; i < values.length; i++) {
    heatColor(values[i], minWall, c);
    const r = Math.round(c.r * 255), g = Math.round(c.g * 255), b = Math.round(c.b * 255);
    const o = (from + i) * 9;
    for (let v = 0; v < 3; v++) { arr[o + v * 3] = r; arr[o + v * 3 + 1] = g; arr[o + v * 3 + 2] = b; }
  }
  h.colors.needsUpdate = true;
}

export function initHeatmaps(onChange: () => void) {
  invalidate = onChange;
  return onThicknessChunk((meshId, from, values, minWall) => {
    const h = heats.get(meshId);
    if (h?.colors) { paint(h, from, values, minWall); invalidate(); }
  });
}

/** Heatmap geometry for a mesh; starts loading on first call, undefined until ready. */
export function heatGeometry(meshId: Id): THREE.BufferGeometry | undefined {
  let h = heats.get(meshId);
  if (!h) {
    h = {};
    heats.set(meshId, h);
    const heat = h;
    h.loading = geometryWorker().expand(meshId).then((soup) => {
      if (!soup) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(soup, 3));
      const colors = new THREE.BufferAttribute(new Uint8Array(soup.length), 3, true);
      g.setAttribute('color', colors);
      g.computeBoundingSphere();
      heat.geometry = g; heat.colors = colors;
      const r = getInspection(meshId);
      paint(heat, 0, r?.thickness?.perTriangle ?? new Float32Array(soup.length / 9).fill(NaN), r?.thickness?.minWall ?? 1);
      invalidate();
    });
  }
  return h.geometry;
}
