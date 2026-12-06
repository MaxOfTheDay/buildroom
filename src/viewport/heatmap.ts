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
import { HEAT_TEX_WIDTH as W, encodeHeat, valueTexels } from '../geometry/heat-textures';

/** Thin = the problem-area red (one red per meaning, docs/design-system.md viewport rules). */
/**
 * Wall-thickness colours: red under the minimum wall, amber at it fading to the neutral part shade at 3× it, so
 * only walls worth a look carry colour (a build of sound parts reads as plain parts, not as a sea of teal).
 * Not yet measured = a darker grey. The legend (app/ViewMenus.tsx) and the menu swatch use the same values.
 */
export const HEAT_LEGEND = { thin: VP.affected as string, lo: '#f0b94a', hi: VP.parts[0] as string, unknown: '#5e6676' };
const rgb = (hex: string) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

/** The minimum wall the colours are measured against (the issues store's value, set by bind.ts). */
const minWall = uniform(0.8);
export function setHeatMinWall(mm: number) { minWall.value = mm; }

/**
 * A data texture read with textureLoad (no filtering). Leave `internalFormat` unset: WebGPU takes it verbatim as
 * the GPU format, so a WebGL name such as 'R32UI' made the texture invalid there and the heatmap drew nothing.
 * Both backends derive the right format from format + type (test/heat-gpu-formats.test.ts).
 */
function dataTexture(data: Float32Array | Uint32Array, rows: number, format: THREE.PixelFormat, type: THREE.TextureDataType) {
  const t = new THREE.DataTexture(data, W, rows, format, type);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
/** The three textures of a heatmap (exported for the format test). */
export function makeHeatTextures(positions: Float32Array, indices: Uint32Array, values: Float32Array) {
  return {
    pos: dataTexture(positions, positions.length / 4 / W, THREE.RGBAFormat, THREE.FloatType),
    idx: dataTexture(indices, indices.length / W, THREE.RedIntegerFormat, THREE.UnsignedIntType),
    val: dataTexture(values, values.length / W, THREE.RedFormat, THREE.FloatType),
  };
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
interface Heat { failed?: boolean; draw?: HeatDraw; values?: Float32Array; val?: THREE.DataTexture; textures: THREE.Texture[]; uploadTimer?: ReturnType<typeof setTimeout> }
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
/**
 * Checks a new heatmap on the GPU before it replaces the shaded part (textures created, pipeline compiled).
 * Until it says yes, and whenever it says no, the part stays drawn as usual: a colour mode must never hide geometry.
 */
export type HeatVerifier = (draw: HeatDraw, textures: THREE.Texture[]) => Promise<boolean>;
let verify: HeatVerifier = async () => true;
/** Streaming chunks re-upload the value texture at most this often (it is the whole texture each time). */
const UPLOAD_MS = 200;

function upload(h: Heat) {
  if (!h.val || h.uploadTimer) return;
  h.uploadTimer = setTimeout(() => { h.uploadTimer = undefined; if (h.val) { h.val.needsUpdate = true; invalidate(); } }, UPLOAD_MS);
}

export function initHeatmaps(onChange: () => void, verifier?: HeatVerifier) {
  invalidate = onChange;
  if (verifier) verify = verifier;
  return onThicknessChunk((meshId, from, values) => {
    const h = heats.get(meshId);
    if (!h?.values) return;
    encodeHeat(values, h.values, from);
    upload(h);
  });
}

/**
 * Heatmap draw for a mesh; starts loading on first call. Undefined until it is ready and verified on the GPU, and
 * for meshes over HEAT_MAX_TRIANGLES or a failed check: the caller then keeps drawing the part shaded.
 */
export function heatDraw(meshId: Id): HeatDraw | undefined {
  let h = heats.get(meshId);
  if (!h) {
    const heat: Heat = { textures: [] };
    heats.set(meshId, heat);
    h = heat;
    void geometryWorker().heatTextures(meshId).then((r) => {
      if (!r || heats.get(meshId) !== heat) return;
      const triangles = (meshes.info(meshId)?.triangles ?? 0);
      const values = valueTexels(triangles);
      const measured = getInspection(meshId)?.thickness?.perTriangle;
      if (measured) encodeHeat(measured, values);
      const { pos, idx, val } = makeHeatTextures(r.positions, r.indices, values);
      const geometry = new THREE.BufferGeometry();
      geometry.setDrawRange(0, triangles * 3);
      const info = meshes.info(meshId);
      if (info) {
        const min = new THREE.Vector3(...info.bounds.min), max = new THREE.Vector3(...info.bounds.max);
        geometry.boundingSphere = new THREE.Sphere(min.clone().add(max).multiplyScalar(0.5), max.distanceTo(min) / 2);
      }
      heat.textures = [pos, idx, val];
      heat.values = values; heat.val = val;
      const draw: HeatDraw = { geometry, material: new HeatMaterial(pos, idx, val), triangles };
      return verify(draw, heat.textures).catch(() => false).then((ok) => {
        if (heats.get(meshId) !== heat) return;
        if (ok) heat.draw = draw;
        else { heat.failed = true; console.warn(`Wall-thickness heatmap could not be drawn on this device for ${meshId}; showing the part shaded.`); }
        invalidate();
      });
    });
  }
  return h.draw;
}

/**
 * The GPU check for a renderer: on WebGPU, create the textures and compile the heatmap pipeline inside a
 * validation error scope (WebGPU reports invalid textures and shaders there, not as exceptions). WebGL 2
 * raises no such errors to catch; it passes.
 */
export function gpuVerifier(renderer: THREE.WebGPURenderer, camera: THREE.Camera): HeatVerifier {
  return async (draw, textures) => {
    const backend = renderer.backend as { isWebGPUBackend?: boolean; device?: GPUDevice };
    const device = backend.isWebGPUBackend ? backend.device : undefined;
    if (!device) return true;
    device.pushErrorScope('validation');
    let thrown = false;
    try {
      for (const t of textures) renderer.initTexture(t);
      const probe = new THREE.InstancedMesh(draw.geometry, draw.material, 1);
      probe.frustumCulled = false;
      await renderer.compileAsync(probe, camera);
    } catch { thrown = true; }
    const error = await device.popErrorScope();
    if (error) console.warn('Heatmap GPU check:', error.message);
    return !thrown && !error;
  };
}
