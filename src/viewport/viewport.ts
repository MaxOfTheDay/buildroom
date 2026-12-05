/**
 * Imperative Three.js viewport (CLAUDE.md §2, SPIKES.md §1).
 * - Renders on demand: a frame is drawn only after invalidate() (camera, selection, transform, scene change).
 * - Adaptive resolution: the pixel ratio drops while the user interacts and is restored at rest.
 * - Z is up, millimetres, right-handed.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { EffectiveVolume } from '../machines';
import { PartLayer } from './parts';

export interface ViewportStats {
  backend: string;
  framesDrawn: number;
  lastFrameMs: number;
  interactiveFps: number;
  pixelRatio: number;
  triangles: number;
  instances: number;
  interacting: boolean;
}

const REST_DELAY_MS = 180;           // idle time after the last camera change before full quality
const MIN_PIXEL_RATIO = 0.5;
const FRAME_BUDGET_MS = 16.7;

export class Viewport {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 1, 1, 50000);
  readonly controls: OrbitControls;
  readonly parts: PartLayer;
  readonly overlay = new THREE.Group();   // gizmo, highlights: drawn on top of parts
  private volumeGroup = new THREE.Group();
  private scheduled = 0;
  private restTimer = 0;
  readonly basePixelRatio = Math.min(devicePixelRatio || 1, 2);
  private interactiveRatio = this.basePixelRatio * 0.75;
  private recent: number[] = [];
  private lastFrameAt = 0;
  private resizeObs: ResizeObserver;
  private beforeRender: (() => void)[] = [];
  private statsListeners = new Set<(s: ViewportStats) => void>();
  stats: ViewportStats = { backend: '', framesDrawn: 0, lastFrameMs: 0, interactiveFps: 0, pixelRatio: 1, triangles: 0, instances: 0, interacting: false };
  /** Benchmark hook: when set, renders continuously while true (camera driven by the caller). */
  continuous = false;
  /** Benchmark hook: false keeps the pixel ratio fixed (no adaptive resolution). */
  adaptive = true;
  private ready = false;

  constructor(readonly container: HTMLElement) {
    const forceWebGL = location.hash.includes('webgl');
    this.renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
    this.renderer.setPixelRatio(this.basePixelRatio);
    container.prepend(this.renderer.domElement);

    this.scene.background = new THREE.Color('#14171c');
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(700, -900, 650);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a3f48', 1.5));
    const head = new THREE.DirectionalLight('#ffffff', 1.8);
    head.position.set(0.3, 0.5, 1); // headlight: follows the camera
    this.camera.add(head);
    this.scene.add(this.camera);
    this.scene.add(this.volumeGroup);
    this.parts = new PartLayer(() => this.invalidate());
    this.scene.add(this.parts.root);
    this.scene.add(this.overlay);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false; // damping needs a continuous loop
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => this.invalidate());
    this.controls.addEventListener('start', () => this.beginInteraction());
    this.controls.addEventListener('end', () => this.endInteraction());
    this.renderer.domElement.addEventListener('wheel', () => { this.beginInteraction(); this.endInteraction(); }, { passive: true });

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
  }

  async init() {
    await this.renderer.init();
    const b = this.renderer.backend as { isWebGPUBackend?: boolean };
    this.stats.backend = b.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
    this.ready = true;
    this.resize();
  }

  dispose() {
    cancelAnimationFrame(this.scheduled);
    clearTimeout(this.restTimer);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.parts.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  onStats(fn: (s: ViewportStats) => void) { this.statsListeners.add(fn); return () => this.statsListeners.delete(fn); }
  addBeforeRender(fn: () => void) { this.beforeRender.push(fn); }

  /** Request one frame. Cheap to call many times per event. */
  invalidate() {
    if (!this.ready) return;
    if (!this.scheduled) this.scheduled = requestAnimationFrame(this.frame);
  }

  get interacting() { return this.stats.interacting; }

  /** Lower resolution and detail while the camera or a gizmo moves. */
  beginInteraction() {
    clearTimeout(this.restTimer);
    if (this.stats.interacting) return;
    this.stats.interacting = true;
    this.recent = [];
    if (this.adaptive) this.setPixelRatio(this.interactiveRatio);
    this.invalidate();
  }

  endInteraction() {
    clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => {
      this.stats.interacting = false;
      this.setPixelRatio(this.basePixelRatio);
      this.invalidate();
    }, REST_DELAY_MS);
  }

  setVolume(v: EffectiveVolume) {
    for (const c of [...this.volumeGroup.children]) {
      this.volumeGroup.remove(c);
      (c as THREE.Mesh).geometry?.dispose();
    }
    const known = v.known;
    const sx = known ? v.size.x : 400, sy = known ? v.size.y : 400;
    const cx = known ? (v.min[0] + v.max[0]) / 2 : 0, cy = known ? (v.min[1] + v.max[1]) / 2 : 0;
    // plate grid: 10 mm minor, 50 mm major
    const minor: number[] = [], major: number[] = [];
    for (let x = 0; x <= sx + 1e-6; x += 10) (Math.round(x) % 50 === 0 ? major : minor).push(cx - sx / 2 + x, cy - sy / 2, 0, cx - sx / 2 + x, cy + sy / 2, 0);
    for (let y = 0; y <= sy + 1e-6; y += 10) (Math.round(y) % 50 === 0 ? major : minor).push(cx - sx / 2, cy - sy / 2 + y, 0, cx + sx / 2, cy - sy / 2 + y, 0);
    const lines = (pts: number[], color: string, opacity = 1) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
    };
    this.volumeGroup.add(lines(minor, '#242a33', known ? 1 : 0.6), lines(major, '#2e3440', known ? 1 : 0.6));
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), new THREE.MeshBasicMaterial({ color: '#1a1e25', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    plate.position.set(cx, cy, -0.05);
    this.volumeGroup.add(plate);
    if (known && v.shape === 'cylinder') {
      // circles at the bottom and top, plus four vertical edges
      const r = v.size.x / 2, n = 96, pts: number[] = [];
      for (const z of [0, v.size.z]) for (let k = 0; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
        pts.push(cx + r * Math.cos(a0), cy + r * Math.sin(a0), z, cx + r * Math.cos(a1), cy + r * Math.sin(a1), z);
      }
      for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; pts.push(cx + r * Math.cos(a), cy + r * Math.sin(a), 0, cx + r * Math.cos(a), cy + r * Math.sin(a), v.size.z); }
      this.volumeGroup.add(lines(pts, '#5a6475'));
    } else if (known) {
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(v.size.x, v.size.y, v.size.z)), new THREE.LineBasicMaterial({ color: '#5a6475' }));
      box.position.set(cx, cy, v.size.z / 2);
      this.volumeGroup.add(box);
    }
    this.frameVolume(known ? v.size : { x: 400, y: 400, z: 200 }, [cx, cy]);
  }

  private frameVolume(size: { x: number; y: number; z: number }, c: [number, number]) {
    const r = Math.hypot(size.x, size.y, size.z) / 2;
    const dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.3;
    const target = new THREE.Vector3(c[0], c[1], size.z * 0.35);
    const dir = new THREE.Vector3(0.55, -0.75, 0.5).normalize();
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.5, dist / 1000);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.invalidate();
  }

  /** Frame a world-space box (used for F = frame selection). */
  frameBox(box: THREE.Box3) {
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(10, box.getSize(new THREE.Vector3()).length() / 2);
    const dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.1;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, dist);
    this.controls.update();
    this.invalidate();
  }

  setPixelRatio(r: number) {
    if (Math.abs(this.renderer.getPixelRatio() - r) < 1e-3) return;
    this.renderer.setPixelRatio(r);
    this.stats.pixelRatio = r;
  }

  private resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  private frame = () => {
    this.scheduled = 0;
    const t0 = performance.now();
    for (const fn of this.beforeRender) fn();
    this.parts.update(this.camera, this.renderer.domElement.clientHeight, this.stats.interacting);
    this.renderer.render(this.scene, this.camera);
    const now = performance.now();
    const s = this.stats;
    s.framesDrawn++;
    s.lastFrameMs = now - t0;
    s.triangles = this.parts.drawnTriangles;
    s.instances = this.parts.instanceCount;
    s.pixelRatio = this.renderer.getPixelRatio();
    if (s.interacting || this.continuous) {
      // frame-to-frame time while interacting includes GPU time (rAF waits on it)
      if (this.lastFrameAt) this.recent.push(now - this.lastFrameAt);
      if (this.recent.length > 30) this.recent.shift();
      if (this.recent.length >= 10) {
        const avg = this.recent.reduce((a, b) => a + b, 0) / this.recent.length;
        s.interactiveFps = 1000 / avg;
        if (this.adaptive) this.adapt(avg);
      }
    }
    this.lastFrameAt = now;
    for (const fn of this.statsListeners) fn(s);
    if (s.interacting || this.continuous) this.invalidate(); // keep measuring while the gesture lasts
  };

  /** Adaptive resolution during interaction: step the pixel ratio to stay near the frame budget. */
  private adapt(avgMs: number) {
    let r = this.interactiveRatio;
    if (avgMs > FRAME_BUDGET_MS * 1.15) r = Math.max(MIN_PIXEL_RATIO, r * 0.8);
    else if (avgMs < FRAME_BUDGET_MS * 0.6) r = Math.min(this.basePixelRatio, r * 1.15);
    if (Math.abs(r - this.interactiveRatio) > 0.02) {
      this.interactiveRatio = r;
      this.recent = [];
      if (this.stats.interacting || this.continuous) this.setPixelRatio(r);
    }
  }
}
