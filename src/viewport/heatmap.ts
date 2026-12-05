/**
 * Wall-thickness heatmap: the mesh is drawn by vertex pulling (one non-indexed draw of 3 vertices per triangle,
 * no vertex attributes). The vertex shader reads the triangle's corner index, the shared vertex and the triangle's
 * measured value from three textures (`src/geometry/heat-textures.ts`); the fragment shader maps the value against
 * the minimum wall. So there is no triangle-soup copy and no colour buffer: about 24 bytes per triangle on the GPU
 * instead of 45 on the main thread and 45 again on the GPU, and a new minimum wall only changes a uniform.
 */
import * as THREE from 'three/webgpu';
import { uniform, vertexIndex, textureLoad, ivec2, int, varying, vec3, float, mix, clamp, select, positionLocal } from 'three/tsl';
import type { Id } from '../core/model/types';
import { geometryWorker, meshes } from '../geometry/client';
import { getInspection } from '../core/issues/store';
import { onThicknessChunk } from '../core/issues/thickness';
import { VP } from './colors';
import { HEAT_TEX_WIDTH as W, rowsFor, encodeHeat, valueTexels } from '../geometry/heat-textures';

/** Thin = the problem-area red (one red per meaning, docs/design-system.md viewport rules). */
export const HEAT_LEGEND = { thin: VP.affected as string, lo: '#f7e463', hi: '#4fc1c6', unknown: '#5e6676' };
const rgb = (hex: string) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

/** The minimum wall the colours are measured against (the issues store's value, set by bind.ts). */
const minWall = uniform(0.8);
export function setHeatMinWall(mm: number) { minWall.value = mm; }

function dataTexture(data: Float32Array | Uint32Array, rows: number, format: THREE.PixelFormat, type: THREE.TextureDataType) {
  const t = new THREE.DataTexture(data, W, rows, format, type);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
const at = (index: Parameters<typeof int>[0]) => { const i = int(index); return ivec2(i.mod(W), i.div(W)); };

/** Node material that pulls its vertices from textures before instancing is applied (positionNode would come after it). */
class HeatMaterial extends THREE.MeshStandardNodeMaterial {
  constructor(private pos: THREE.DataTexture, private idx: THREE.DataTexture, val: THREE.DataTexture) {
    super({ roughness: 0.8, metalness: 0, flatShading: true });
    const tri = int(vertexIndex).div(3);
    const d = varying(textureLoad(val, at(tri)).x, 'vHeat');
    const thick = clamp(d.sub(minWall).div(minWall.mul(2)), 0, 1);
    const colour = select(d.lessThan(0), rgb(HEAT_LEGEND.unknown), select(d.lessThan(minWall), rgb(HEAT_LEGEND.thin), mix(rgb(HEAT_LEGEND.lo), rgb(HEAT_LEGEND.hi), thick)));
    this.colorNode = colour;
    this.emissiveNode = colour.mul(float(0.08));
  }
  setupPosition(builder: Parameters<THREE.MeshStandardNodeMaterial['setupPosition']>[0]) {
    const corner = int(textureLoad(this.idx, at(int(vertexIndex))).x);
    positionLocal.assign(textureLoad(this.pos, at(corner)).xyz);
    return super.setupPosition(builder);
  }
}

export interface HeatDraw { geometry: THREE.BufferGeometry; material: THREE.Material; triangles: number }
interface Heat { draw?: HeatDraw; values?: Float32Array; val?: THREE.DataTexture; textures: THREE.Texture[]; uploadTimer?: ReturnType<typeof setTimeout> }
const heats = new Map<Id, Heat>();
meshes.onRelease((id) => {
  const h = heats.get(id);
  if (!h) return;
  clearTimeout(h.uploadTimer);
  h.draw?.geometry.dispose(); h.draw?.material.dispose();
  for (const t of h.textures) t.dispose();
  heats.delete(id);
});
let invalidate = () => {};
/** Streaming chunks re-upload the value texture at most this often (it is the whole texture each time). */
const UPLOAD_MS = 200;

function upload(h: Heat) {
  if (!h.val || h.uploadTimer) return;
  h.uploadTimer = setTimeout(() => { h.uploadTimer = undefined; if (h.val) { h.val.needsUpdate = true; invalidate(); } }, UPLOAD_MS);
}

export function initHeatmaps(onChange: () => void) {
  invalidate = onChange;
  return onThicknessChunk((meshId, from, values) => {
    const h = heats.get(meshId);
    if (!h?.values) return;
    encodeHeat(values, h.values, from);
    upload(h);
  });
}

/** Heatmap draw for a mesh; starts loading on first call, undefined until ready (and for meshes over HEAT_MAX_TRIANGLES, which stay shaded). */
export function heatDraw(meshId: Id): HeatDraw | undefined {
  let h = heats.get(meshId);
  if (!h) {
    const heat: Heat = { textures: [] };
    heats.set(meshId, heat);
    h = heat;
    void geometryWorker().heatTextures(meshId).then((r) => {
      if (!r || heats.get(meshId) !== heat) return;
      const triangles = (meshes.info(meshId)?.triangles ?? 0);
      const pos = dataTexture(r.positions, r.positions.length / 4 / W, THREE.RGBAFormat, THREE.FloatType);
      const idx = dataTexture(r.indices, r.indices.length / W, THREE.RedIntegerFormat, THREE.UnsignedIntType);
      idx.internalFormat = 'R32UI';
      const values = valueTexels(triangles);
      const measured = getInspection(meshId)?.thickness?.perTriangle;
      if (measured) encodeHeat(measured, values);
      const val = dataTexture(values, rowsFor(triangles), THREE.RedFormat, THREE.FloatType);
      const geometry = new THREE.BufferGeometry();
      geometry.setDrawRange(0, triangles * 3);
      const info = meshes.info(meshId);
      if (info) {
        const min = new THREE.Vector3(...info.bounds.min), max = new THREE.Vector3(...info.bounds.max);
        geometry.boundingSphere = new THREE.Sphere(min.clone().add(max).multiplyScalar(0.5), max.distanceTo(min) / 2);
      }
      heat.textures = [pos, idx, val];
      heat.values = values; heat.val = val;
      heat.draw = { geometry, material: new HeatMaterial(pos, idx, val), triangles };
      invalidate();
    });
  }
  return h.draw;
}
