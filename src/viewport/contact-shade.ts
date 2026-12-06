/**
 * Contact shade: a soft darkening of the plate right around where parts touch it, so a part reads as resting on the
 * plate instead of floating over a grid. Not a shadow from a light (no direction, nothing on the parts themselves).
 *
 * How: the parts' coarsest detail level is drawn from below with an orthographic camera into a small texture over the
 * plate (one texel ≈ 0.6 mm), each texel holding how close the lowest surface above it is to the plate (1 at the
 * plate, 0 from SHADE_HEIGHT up). Two blur passes soften it; the plate shader (plate.ts) multiplies by it.
 * It depends only on where the copies are, not on the camera: it is drawn again only when a copy moves, appears or
 * goes, so orbiting and zooming cost one texture read per plate pixel.
 */
import * as THREE from 'three/webgpu';
import { positionWorld, vec3, float, clamp, texture, uv, uniform } from 'three/tsl';

/** Surfaces this high above the plate (mm) and higher add nothing. */
export const SHADE_HEIGHT = 10;
/** Blur radius in mm (the shade reaches about this far past a part's footprint). */
const BLUR_MM = 5;
const TEXEL_MM = 0.6;
const MAX_RES = 1024;
/** Gaussian weights for 9 taps (σ ≈ 2 taps), normalised. */
const WEIGHTS = [0.0276, 0.0663, 0.1238, 0.1802, 0.2042, 0.1802, 0.1238, 0.0663, 0.0276];

export interface Footprint { geometry: THREE.BufferGeometry; matrices: THREE.Matrix4[] }

export class ContactShade {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera();
  private draw: THREE.RenderTarget;
  private blur: THREE.RenderTarget;
  /** The blurred shade the plate reads. */
  readonly target: THREE.RenderTarget;
  private meshes = new Map<THREE.BufferGeometry, THREE.InstancedMesh>();
  private heightMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  private passH: THREE.QuadMesh;
  private passV: THREE.QuadMesh;
  private step = { h: uniform(new THREE.Vector2()), v: uniform(new THREE.Vector2()) };
  /** True when the copies changed since the shade was last drawn. */
  dirty = true;
  /** Time the last update took on the CPU (ms; GPU work is queued). */
  lastMs = 0;

  constructor() {
    const opts = { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.draw = new THREE.RenderTarget(1, 1, { ...opts, depthBuffer: true });
    this.blur = new THREE.RenderTarget(1, 1, opts);
    this.target = new THREE.RenderTarget(1, 1, opts);
    // closeness to the plate of the lowest surface over each texel; drawn from below, so depth keeps the lowest
    const t = clamp(float(1).sub(positionWorld.z.div(SHADE_HEIGHT)), 0, 1);
    this.heightMat.colorNode = vec3(t.mul(t));
    const pass = (src: THREE.Texture, dir: THREE.UniformNode<'vec2', THREE.Vector2>) => {
      const m = new THREE.MeshBasicNodeMaterial();
      let sum: THREE.Node<'float'> = float(0);
      WEIGHTS.forEach((w, k) => { sum = sum.add(texture(src, uv().add(dir.mul(k - 4))).r.mul(w)); });
      m.colorNode = vec3(sum);
      return new THREE.QuadMesh(m);
    };
    this.passH = pass(this.draw.texture, this.step.h);
    this.passV = pass(this.blur.texture, this.step.v);
    this.cam.up.set(0, 1, 0);
  }

  /** The plate rectangle (a cylinder's bounding square). */
  setPlate(cx: number, cy: number, sx: number, sy: number) {
    const rx = Math.min(MAX_RES, Math.ceil(sx / TEXEL_MM)), ry = Math.min(MAX_RES, Math.ceil(sy / TEXEL_MM));
    for (const t of [this.draw, this.blur, this.target]) t.setSize(rx, ry);
    // from below, looking up: the image is mirrored in X (plate.ts reads it so)
    this.cam.left = -sx / 2; this.cam.right = sx / 2; this.cam.top = sy / 2; this.cam.bottom = -sy / 2;
    this.cam.near = 0.5; this.cam.far = 1 + SHADE_HEIGHT;
    this.cam.position.set(cx, cy, -1);
    this.cam.lookAt(cx, cy, 0);
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld();
    // tap spacing in mm, so the blur reaches BLUR_MM whatever the texel size
    const spread = BLUR_MM / 4; // the outermost taps sit 4 steps out
    this.step.h.value.set(spread / sx, 0);
    this.step.v.value.set(0, spread / sy);
    this.dirty = true;
  }

  /** The copies on the plate: one instanced mesh per part (its coarsest level), shared geometry. */
  setFootprints(list: Footprint[]) {
    const seen = new Set<THREE.BufferGeometry>();
    for (const f of list) {
      seen.add(f.geometry);
      let m = this.meshes.get(f.geometry);
      if (m && m.instanceMatrix.count < f.matrices.length) { this.scene.remove(m); m.dispose(); m = undefined; }
      if (!m) {
        m = new THREE.InstancedMesh(f.geometry, this.heightMat, Math.max(4, f.matrices.length * 2));
        m.frustumCulled = false;
        this.meshes.set(f.geometry, m);
        this.scene.add(m);
      }
      f.matrices.forEach((mx, i) => m!.setMatrixAt(i, mx));
      m.count = f.matrices.length;
      m.instanceMatrix.needsUpdate = true;
    }
    for (const [g, m] of this.meshes) if (!seen.has(g)) { this.scene.remove(m); m.dispose(); this.meshes.delete(g); }
    this.dirty = true;
  }

  /** Draw the shade again if the copies changed. Leaves the renderer drawing to the canvas. */
  update(renderer: THREE.WebGPURenderer) {
    if (!this.dirty) return;
    this.dirty = false;
    const t0 = performance.now();
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.draw);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(this.blur);
    this.passH.render(renderer);
    renderer.setRenderTarget(this.target);
    this.passV.render(renderer);
    renderer.setRenderTarget(prev);
    this.lastMs = performance.now() - t0;
  }

  dispose() {
    for (const m of this.meshes.values()) m.dispose();
    this.meshes.clear();
    for (const t of [this.draw, this.blur, this.target]) t.dispose();
    this.heightMat.dispose();
  }
}
