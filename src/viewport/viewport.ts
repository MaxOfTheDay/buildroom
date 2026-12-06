/**
 * Imperative Three.js viewport (CLAUDE.md §2, SPIKES.md §1).
 * - Renders on demand: a frame is drawn only after invalidate() (camera, selection, transform, scene change).
 * - Adaptive quality: while the user interacts, resolution and detail drop only if frames are
 *   measured slow (`quality.ts`), and are restored at rest.
 * - Z is up, millimetres, right-handed.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { EffectiveVolume } from '../machines';
import { PartLayer, setPartScheme, setShaderVolume } from './parts';
import { geometryWorker } from '../geometry/client';
import { QualityGovernor, qualityProfile } from './quality';
import type { ViewportQuality } from '../core/settings';
import { orbitButtons, leftOrbits } from './navigation';
import type { Navigation } from '../core/settings';
import { VP_SCENE, type VpScheme } from './colors';
import { PickMarks } from './pick-marks';
import { ToolMarks } from './tool-marks';
import { SelectionMarks } from './selection-marks';
import { anchorLens, followResize, viewOffset, type Lens, type Rect } from './lens';
import { buildPlate, setPlatePixelRatio, setPlateShadeTexture } from './plate';
import { ContactShade } from './contact-shade';
import { LineSegments2 } from 'three/addons/lines/webgpu/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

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

const REST_DELAY_MS = 120;           // idle time after the last camera change before full quality
const IDLE_GAP_MS = 100;
/** Frame cost (CPU + GPU, while moving) above which edge smoothing pauses during gestures: headroom for 60 Hz. */
const MOTION_AA_MS = 14;
const WARM_CHUNK = 60;             // level meshes per idle slot for warmParts (~10 ms of setup on Max's laptop)
const WARM_ORDER = ['xray', 'solid'] as const; // slowest first switch first; Wireframe draws its own twins (parts.ts WireMaterial)
const idle = (fn: (left: () => number) => void) => ('requestIdleCallback' in window ? requestIdleCallback((d) => fn(() => d.timeRemaining()), { timeout: 3000 }) : setTimeout(() => fn(() => 0), 500));            // a gap between interactive frames longer than this is a pause, not a frame

export type CameraView = 'iso' | 'top' | 'front' | 'right' | 'bottom' | 'back' | 'left';
// top and bottom are a hair off vertical: OrbitControls cannot look exactly along its up axis (Z)
const VIEWS: Record<CameraView, THREE.Vector3> = {
  iso: new THREE.Vector3(0.55, -0.75, 0.5), top: new THREE.Vector3(0, -0.001, 1), front: new THREE.Vector3(0, -1, 0.0001), right: new THREE.Vector3(1, 0, 0.0001),
  bottom: new THREE.Vector3(0, -0.001, -1), back: new THREE.Vector3(0, 1, 0.0001), left: new THREE.Vector3(-1, 0, 0.0001),
};
/** Free space around a framed box, as a fraction of the view (each side). */
const FRAME_MARGIN = 0.06;
/** Render order of the plate; its lines draw right after it, both before every part (they are background). */
const PLATE_ORDER = -2;

export class Viewport {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 1, 1, 50000);
  readonly controls: OrbitControls;
  readonly parts: PartLayer;
  readonly overlay = new THREE.Group();   // gizmo, highlights: drawn on top of parts
  /** Brackets on the selected copies and their footprint (bind.ts keeps them in step). */
  readonly marks = new SelectionMarks();
  /** What a pick tool (Lay flat, Label) would use under the pointer (pick-marks.ts). */
  readonly pickMarks: PickMarks;
  /** What a part tool is defining (Cut plane and ghost, Scale's size before): outside the clipping group. */
  readonly toolMarks: ToolMarks;
  private volumeGroup = new THREE.Group();
  /** Soft darkening of the plate around where copies touch it (contact-shade.ts); redrawn only when copies move. */
  private shade = new ContactShade();
  private shadeEpoch = -1;
  private hemi = new THREE.HemisphereLight();
  private key = new THREE.DirectionalLight();
  private scheduled = 0;
  private restTimer = 0;
  /** Pixel ratio at rest; set by the quality setting (`setQuality`). */
  basePixelRatio = qualityProfile('auto', devicePixelRatio).pixelRatio;
  private quality = new QualityGovernor(this.basePixelRatio);
  private recent: number[] = [];
  private lastFrameAt = 0;
  private resizeObs: ResizeObserver;
  /** The boxes around the canvas (watchAround); handled a frame later, so it never feeds a ResizeObserver loop. */
  private aroundObs: ResizeObserver;
  private aroundFrame = 0;
  /** Framed view in window pixels; panes crop the canvas without changing it (lens.ts). */
  private lens?: Lens;
  private rect?: Rect;
  private beforeRender: (() => void)[] = [];
  private statsListeners = new Set<(s: ViewportStats) => void>();
  private cameraListeners = new Set<() => void>();
  /** The build volume as drawn (a 400 × 400 × 200 stand-in while unknown), for camera views. */
  private volumeBox = new THREE.Box3(new THREE.Vector3(-200, -200, 0), new THREE.Vector3(200, 200, 200));
  stats: ViewportStats = { backend: '', framesDrawn: 0, lastFrameMs: 0, interactiveFps: 0, pixelRatio: 1, triangles: 0, instances: 0, interacting: false };
  /** Benchmark hook: when set, renders continuously while true (camera driven by the caller). */
  continuous = false;
  /**
   * Edge smoothing (MSAA ×4) while moving. On Max's laptop (Intel Gen-9, 1920×1080) MSAA was a third of a frame:
   * 300 parts 21 ms with it, 14 ms without; an empty frame 8.4 vs 5.8 ms. So it pauses during gestures where frames
   * cost more than MOTION_AA_MS (measured, then kept for the session), always in Battery, never in High; the
   * frame drawn at rest is smoothed again. WebGPU only: WebGL 2's canvas smoothing is fixed when the context is made.
   */
  private motionAA = true;
  private motionCosts: number[] = [];
  /** Benchmark hook: false keeps the pixel ratio fixed (no adaptive resolution). */
  adaptive = true;
  private ready = false;
  private scheme: VpScheme = 'dark';
  private lastVolume?: EffectiveVolume;
  /** Mouse preset (Settings); see navigation.ts. */
  navigation: Navigation = 'buildroom';
  /** True when a plain left drag orbits; otherwise it draws a selection box (interaction.ts). */
  get leftOrbits() { return leftOrbits(this.navigation); }

  constructor(readonly container: HTMLElement) {
    const forceWebGL = location.hash.includes('webgl');
    this.renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
    // the GPU device or WebGL context went away (driver reset, out of memory): stop drawing and tell the host,
    // which offers Restart view; three's default handler only logs an error
    this.renderer.onDeviceLost = (info: { api: string; message: string }) => {
      if (this.lost) return;
      this.lost = true;
      cancelAnimationFrame(this.scheduled);
      for (const fn of this.lostListeners) fn(info.message);
    };
    this.renderer.setPixelRatio(this.basePixelRatio);
    setPlatePixelRatio(this.basePixelRatio);
    setPlateShadeTexture(this.shade.target.texture);
    container.prepend(this.renderer.domElement);
    this.applyScheme();

    // no scene background: the canvas is cleared transparent and its CSS gradient shows through (free: no draw)
    this.renderer.setClearColor(0x000000, 0);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(700, -900, 650);
    // sky along +Z (Z is up here; three's default is +Y, which lit the back wall instead of the tops)
    this.hemi.position.set(0, 0, 1);
    this.scene.add(this.hemi);
    // follows the camera, from well above and to the left: tops read lighter than sides and the two sides of a part
    // differ, so form reads without shadows (a light from near the eye flattened every part into one grey)
    this.key.position.set(-0.6, 1, 0.55);
    this.camera.add(this.key);
    this.scene.add(this.camera);
    this.scene.add(this.volumeGroup);
    this.parts = new PartLayer(() => this.invalidate(), (items, planes) => geometryWorker().sectionFaces(items, planes));
    this.scene.add(this.parts.root);
    this.scene.add(this.parts.cutFaces.root); // outside the parts' clipping: each face is clipped by the other planes only
    this.pickMarks = new PickMarks(() => this.invalidate());
    this.parts.root.add(this.pickMarks.root); // clipped by the section view like the parts
    this.pickMarks.setScheme(this.scheme);
    this.toolMarks = new ToolMarks(() => this.invalidate());
    this.scene.add(this.toolMarks.root);
    this.toolMarks.setScheme(this.scheme);
    this.scene.add(this.overlay);
    this.scene.add(this.marks.root);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false; // damping needs a continuous loop
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true; // the wheel zooms toward what is under the pointer, not the screen centre
    this.controls.addEventListener('change', () => this.invalidate());
    this.controls.addEventListener('start', () => this.beginInteraction());
    this.controls.addEventListener('end', () => this.endInteraction());
    this.renderer.domElement.addEventListener('wheel', () => { this.beginInteraction(); this.endInteraction(); }, { passive: true });
    // Mouse preset: the buttons are mapped for each press (modifiers decide), before OrbitControls reads them.
    container.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') this.controls.mouseButtons = orbitButtons(this.navigation, e); }, { capture: true });
    container.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no middle-click autoscroll

    // a new target observed inside an observer callback loops it: pick up newly mounted panes a frame later
    this.resizeObs = new ResizeObserver(() => { this.resize(); requestAnimationFrame(() => this.watchAround()); });
    this.resizeObs.observe(container);
    this.aroundObs = new ResizeObserver(() => { cancelAnimationFrame(this.aroundFrame); this.aroundFrame = requestAnimationFrame(() => this.resize()); });
    this.watchAround();
    this.watchPixelRatio();
  }

  /**
   * The device pixel ratio changes when the window moves to another screen or the page is zoomed; the canvas
   * follows (it was read once, so a window dragged from a 1× monitor to a 2× laptop panel stayed blurry).
   * A resolution media query reports the change; window resize is the fallback where it does not fire.
   */
  private watchPixelRatio() {
    const onResize = () => this.followPixelRatio();
    addEventListener('resize', onResize);
    let unwatchQuery = () => {};
    const watchQuery = () => {
      if (typeof matchMedia !== 'function') return;
      const mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      const changed = () => { this.followPixelRatio(); watchQuery(); }; // a query matches one ratio: watch the new one
      mq.addEventListener('change', changed, { once: true });
      unwatchQuery = () => mq.removeEventListener('change', changed);
    };
    watchQuery();
    this.unwatchPixelRatio = () => { removeEventListener('resize', onResize); unwatchQuery(); };
  }

  private followPixelRatio() {
    if (devicePixelRatio === this.seenPixelRatio) return;
    this.seenPixelRatio = devicePixelRatio;
    const p = qualityProfile(this.qualitySetting, devicePixelRatio);
    this.basePixelRatio = p.pixelRatio;
    this.quality = new QualityGovernor(p.pixelRatio);
    this.setPixelRatio(p.pixelRatio);
    this.resize();
    this.invalidate();
  }
  private seenPixelRatio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  private unwatchPixelRatio = () => {};
  private qualitySetting: ViewportQuality = 'auto';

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
    this.aroundObs.disconnect();
    cancelAnimationFrame(this.aroundFrame);
    this.unwatchPixelRatio();
    this.controls.dispose();
    this.parts.dispose();
    this.toolMarks.dispose();
    this.marks.dispose();
    this.shade.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** True once the GPU device or context was lost: nothing draws until the host makes a new viewport. */
  lost = false;
  private lostListeners = new Set<(message: string) => void>();
  onLost(fn: (message: string) => void) { this.lostListeners.add(fn); return () => this.lostListeners.delete(fn); }

  /** Where the camera looks from and at: carried over to a restarted viewport. */
  get cameraState(): { position: [number, number, number]; target: [number, number, number] } {
    return { position: this.camera.position.toArray() as [number, number, number], target: this.controls.target.toArray() as [number, number, number] };
  }
  set cameraState(v) {
    this.camera.position.fromArray(v.position);
    this.controls.target.fromArray(v.target);
    this.controls.update();
    this.invalidate();
  }

  onStats(fn: (s: ViewportStats) => void) { this.statsListeners.add(fn); return () => this.statsListeners.delete(fn); }
  /** Called after every drawn frame (the axis triad follows the camera). */
  onCamera(fn: () => void) { this.cameraListeners.add(fn); return () => this.cameraListeners.delete(fn); }

  /**
   * Standard views. Front is the −Y side of the volume (the side the default camera faces) until machine
   * profiles say where the door is. Frames `box` when given, else the build volume.
   */
  view(name: CameraView, box?: THREE.Box3) {
    const plate = new THREE.Box3(this.volumeBox.min.clone(), new THREE.Vector3(this.volumeBox.max.x, this.volumeBox.max.y, 0));
    // from above, the plate is what matters; a tall volume would shrink it to a small square
    const target = box && !box.isEmpty() ? box : name === 'top' ? plate : this.volumeBox;
    this.lookAtBox(target, VIEWS[name].clone().normalize());
  }

  /**
   * Puts the camera on `dir` from the box's centre at the distance where the box just fits the view (both the
   * vertical and the horizontal field of view), with FRAME_MARGIN free around it. Exact for the box's corners,
   * so a flat plate or a tall part fill the view instead of a bounding sphere's worth of empty space.
   */
  private lookAtBox(box: THREE.Box3, dir: THREE.Vector3) {
    const c = box.getCenter(new THREE.Vector3());
    this.reanchor();                                                 // explicit framing re-fits to the canvas (lens.ts)
    const dist = this.fitDistance(box, dir);
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.5, dist / 1000);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.invalidate();
  }

  /** Distance from the box centre along `dir` at which every corner is inside the view, with the margin. */
  fitDistance(box: THREE.Box3, dir: THREE.Vector3): number {
    const c = box.getCenter(new THREE.Vector3());
    const f = dir.clone().negate().normalize();                     // looking direction
    const r = new THREE.Vector3().crossVectors(f, this.camera.up).normalize();
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(r, f).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * (1 - 2 * FRAME_MARGIN);
    const tanH = tanV * Math.max(0.1, this.camera.aspect);
    let d = 10;
    const p = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c);
      const z = p.dot(f);                                             // depth relative to the centre
      d = Math.max(d, Math.abs(p.dot(r)) / tanH - z, Math.abs(p.dot(u)) / tanV - z);
    }
    return d;
  }
  /** Run `fn` at the start of every frame, before parts are updated; returns the unregister call.
   *  Calls to invalidate() from inside `fn` join the frame being drawn instead of scheduling another. */
  addBeforeRender(fn: () => void) {
    this.beforeRender.push(fn);
    return () => { this.beforeRender = this.beforeRender.filter(f => f !== fn); };
  }

  /** Request one frame. Cheap to call many times per event. */
  invalidate() {
    this.dirty = true;
    this.schedule();
  }

  /** Run the beforeRender hooks next frame without drawing it, unless one of them (or anything else) invalidates.
   *  Hover uses it: the pick and the draw it causes land in the same frame, and a pick that changes nothing draws nothing. */
  nextFrame() { this.schedule(); }

  private dirty = false;
  private schedule() {
    if (!this.ready || this.lost) return;
    if (!this.scheduled) this.scheduled = requestAnimationFrame(this.frame);
  }

  get interacting() { return this.stats.interacting; }

  /** Lower resolution and detail while the camera or a gizmo moves. */
  beginInteraction() {
    clearTimeout(this.restTimer);
    if (this.stats.interacting) return;
    this.stats.interacting = true;
    this.recent = [];
    this.lastFrameAt = 0; // the first delta would otherwise include the idle time before the gesture
    this.quality.start();
    if (this.adaptive && !this.motionAA) this.setSamples(0);
    this.invalidate();
  }

  endInteraction() {
    clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => {
      this.stats.interacting = false;
      this.quality.start();
      this.setPixelRatio(this.basePixelRatio);
      this.setSamples(4);
      this.invalidate();
    }, REST_DELAY_MS);
  }

  /** Viewport background (Settings): scene colours, plate and volume lines, part shades. */
  setScheme(s: VpScheme) {
    if (s === this.scheme) return;
    this.scheme = s;
    this.applyScheme();
    if (this.lastVolume) this.drawVolume(this.lastVolume);
    this.invalidate();
  }

  /** Backdrop gradient, lights and part shades of the current scheme (colors.ts `VP_SCENE`). */
  private applyScheme() {
    const C = VP_SCENE[this.scheme];
    this.renderer.domElement.style.background = `linear-gradient(${C.bgTop}, ${C.bg})`;
    this.hemi.color.set(C.sky);
    this.hemi.groundColor.set(C.ground);
    this.hemi.intensity = C.hemi;
    this.key.intensity = C.key;
    setPartScheme(this.scheme);
    this.marks.setScheme(this.scheme);
    this.pickMarks?.setScheme(this.scheme);
    this.toolMarks?.setScheme(this.scheme);
  }

  /** The build volume as drawn (a stand-in while unknown). */
  volumeBounds(): THREE.Box3 { return this.volumeBox.clone(); }

  setVolume(v: EffectiveVolume) {
    this.lastVolume = v;
    this.drawVolume(v);
    this.frameVolume(v.known ? v.size : { x: 400, y: 400, z: 200 }, [v.known ? (v.min[0] + v.max[0]) / 2 : 0, v.known ? (v.min[1] + v.max[1]) / 2 : 0]);
  }

  private drawVolume(v: EffectiveVolume) {
    const C = VP_SCENE[this.scheme];
    setShaderVolume(v.known ? { min: v.min, max: v.max, cylinder: v.shape === 'cylinder' } : undefined);
    for (const c of [...this.volumeGroup.children]) {
      this.volumeGroup.remove(c);
      (c as THREE.Mesh).geometry?.dispose();
      if (!c.userData.shared) ((c as THREE.Mesh).material as THREE.Material | undefined)?.dispose();
    }
    const known = v.known;
    const cylinder = known && v.shape === 'cylinder';
    const sx = known ? v.size.x : 400, sy = known ? v.size.y : 400;
    const cx = known ? (v.min[0] + v.max[0]) / 2 : 0, cy = known ? (v.min[1] + v.max[1]) / 2 : 0;
    // The plate (fill, 10/50 mm grid, outline, front edge, contact shade) is one shader mesh (plate.ts), plus a small
    // front arrow. Both are background: drawn first, before every part, with no depth, so parts and the selection
    // outline always cover them (the outline's hull reaches below a part resting on the plate; anything at z = 0 that
    // wrote depth cut it into dashes).
    const [plate, arrow] = buildPlate(C, { cx, cy, sx, sy, cylinder, known }, PLATE_ORDER);
    this.volumeGroup.add(plate, arrow);
    this.shade.setPlate(cx, cy, sx, sy);
    this.volumeBox.set(new THREE.Vector3(cx - sx / 2, cy - sy / 2, 0), new THREE.Vector3(cx + sx / 2, cy + sy / 2, known ? v.size.z : 200));
    if (!known) return;
    // Walls and top: anti-aliased screen-space lines 1 CSS px wide (GL lines are always 1 device px and alias into
    // stairs), fainter than the plate outline: the plate is where parts sit, the walls only bound them. Opaque (their
    // faintness is premixed with the backdrop) and depth-tested without writing depth, so parts hide them.
    const z1 = v.size.z, x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2;
    const pts: number[] = [];
    if (cylinder) {
      const r = sx / 2, n = 128;
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
        pts.push(cx + r * Math.cos(a0), cy + r * Math.sin(a0), z1, cx + r * Math.cos(a1), cy + r * Math.sin(a1), z1);
      }
      for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; pts.push(cx + r * Math.cos(a), cy + r * Math.sin(a), 0, cx + r * Math.cos(a), cy + r * Math.sin(a), z1); }
    } else {
      pts.push(x0, y0, 0, x0, y0, z1, x1, y0, 0, x1, y0, z1, x1, y1, 0, x1, y1, z1, x0, y1, 0, x0, y1, z1,
        x0, y0, z1, x1, y0, z1, x1, y0, z1, x1, y1, z1, x1, y1, z1, x0, y1, z1, x0, y1, z1, x0, y0, z1);
    }
    const g = new LineSegmentsGeometry().setPositions(pts);
    const wallColor = new THREE.Color(C.bg).lerp(new THREE.Color(C.edges), C.volumeOpacity);
    const m = new THREE.Line2NodeMaterial({ color: wallColor, linewidth: C.wallWidth, depthWrite: false });
    const walls = new LineSegments2(g, m);
    walls.computeLineDistances?.();
    walls.raycast = () => {};
    this.volumeGroup.add(walls);
  }

  private frameVolume(size: { x: number; y: number; z: number }, c: [number, number]) {
    const box = new THREE.Box3(new THREE.Vector3(c[0] - size.x / 2, c[1] - size.y / 2, 0), new THREE.Vector3(c[0] + size.x / 2, c[1] + size.y / 2, size.z));
    this.lookAtBox(box, VIEWS.iso.clone().normalize());
  }

  /** Keyboard camera: turn around the target (degrees) and zoom (factor < 1 = closer). */
  orbitBy(azimuthDeg: number, polarDeg: number) {
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromCartesianCoords(off.x, off.z, -off.y); // Z-up → Y-up spherical
    sph.theta += THREE.MathUtils.degToRad(azimuthDeg);
    sph.phi = THREE.MathUtils.clamp(sph.phi + THREE.MathUtils.degToRad(polarDeg), 0.01, Math.PI - 0.01);
    const v = new THREE.Vector3().setFromSpherical(sph);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(v.x, -v.z, v.y));
    this.controls.update();
    this.invalidate();
  }
  zoomBy(f: number) {
    const off = this.camera.position.clone().sub(this.controls.target).multiplyScalar(f);
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
    this.invalidate();
  }

  /** After the first import: the plate and the parts on it, instead of the whole (often tall) volume. */
  framePlate(parts: THREE.Box3) {
    const b = new THREE.Box3(this.volumeBox.min.clone(), new THREE.Vector3(this.volumeBox.max.x, this.volumeBox.max.y, 0)).union(parts);
    this.view('iso', b);
  }

  /**
   * Frame a world-space box (used for F = frame selection). `room` > 1 frames the box that much larger about its
   * centre: showing an issue keeps the part clear of the overlays and leaves some plate around it to see where it is.
   */
  frameBox(box: THREE.Box3, room = 1) {
    if (box.isEmpty()) return;
    const b = room === 1 ? box : box.clone().expandByVector(box.getSize(new THREE.Vector3()).multiplyScalar((room - 1) / 2));
    this.lookAtBox(b, this.camera.position.clone().sub(this.controls.target).normalize());
  }

  /** Viewport quality setting: resolution at rest, adaptive drops while moving, LOD bias. */
  setQuality(q: ViewportQuality) {
    this.qualitySetting = q;
    const p = qualityProfile(q, devicePixelRatio);
    this.basePixelRatio = p.pixelRatio;
    this.quality = new QualityGovernor(p.pixelRatio);
    this.adaptive = p.adaptive;
    this.parts.detail = p.detail;
    this.motionAA = q !== 'battery';
    this.motionCosts = [];
    this.setPixelRatio(p.pixelRatio);
    this.invalidate();
  }

  /** MSAA samples for the canvas (three has no public setter; the backend rebuilds its attachments on change). */
  private setSamples(n: number) {
    const r = this.renderer as unknown as { _samples: number; backend: { isWebGPUBackend?: boolean } };
    if (!r.backend.isWebGPUBackend || r._samples === n) return;
    r._samples = n;
  }

  setPixelRatio(r: number) {
    if (Math.abs(this.renderer.getPixelRatio() - r) < 1e-3) return;
    this.renderer.setPixelRatio(r);
    setPlatePixelRatio(r);
    this.stats.pixelRatio = r;
  }

  /**
   * A pane opened, closed or was dragged, or the window changed. The scene keeps its size and place on screen:
   * the canvas is a window onto the framed view (lens.ts), so the moving edge covers or reveals some of it.
   * Only explicit framing (view buttons, F, a new volume) re-frames to the canvas (`reanchor`).
   */
  /**
   * A pane can move the canvas without resizing it (the 3D view at its minimum width while one side pane grows and
   * the other gives way): watch the boxes around it too, so the lens follows the moved edge. Re-run a frame after
   * each canvas resize, which picks up a pane that mounted since (unfolding one resizes the canvas); observing twice
   * is a no-op. These
   * only move the canvas, which never clears it, so they wait a frame (a sync redraw here can loop the observer).
   */
  private watchAround() {
    for (let el: Element | null = this.container; el && el !== document.body; el = el.parentElement)
      for (const sib of el.parentElement?.children ?? []) if (sib !== el) this.aroundObs.observe(sib);
  }

  private resize() {
    const b = this.container.getBoundingClientRect();
    const r: Rect = { left: b.left, top: b.top, width: this.container.clientWidth, height: this.container.clientHeight };
    if (!r.width || !r.height) return;
    const p = this.rect;
    if (p && p.left === r.left && p.top === r.top && p.width === r.width && p.height === r.height) return; // a box around it changed, not the canvas
    this.renderer.setSize(r.width, r.height, false);
    this.lens = this.lens && this.rect ? followResize(this.lens, this.rect, r, innerWidth, innerHeight) : anchorLens(r, innerWidth, innerHeight);
    this.rect = r;
    this.applyLens();
    // Resizing the canvas clears it. Draw now, inside the ResizeObserver callback (before the browser paints),
    // not on the next animation frame: otherwise every resize step shows an empty canvas for a frame and the
    // viewport flashes black while a pane is dragged.
    if (!this.ready) return;
    cancelAnimationFrame(this.scheduled);
    this.dirty = true;
    this.frame();
  }

  /** Frame to the canvas as it is now; called by every explicit framing before it measures distances. */
  private reanchor() {
    if (!this.rect) return;
    this.lens = anchorLens(this.rect, innerWidth, innerHeight);
    this.applyLens();
  }

  private applyLens() {
    if (!this.lens || !this.rect) return;
    const o = viewOffset(this.lens, this.rect);
    this.camera.aspect = o.fullWidth / o.fullHeight;
    this.camera.setViewOffset(o.fullWidth, o.fullHeight, o.x, o.y, o.width, o.height);
    this.camera.updateProjectionMatrix();
  }

  /** Height in pixels that the camera's field of view spans (the framed view, not the cropped canvas). */
  get viewHeight() { return this.lens?.h ?? this.container.clientHeight; }

  private frame = () => {
    const t0 = performance.now();
    for (const fn of this.beforeRender) fn(); // still scheduled: their invalidate() calls join this frame
    this.scheduled = 0;
    if (!this.dirty && !this.continuous) return;
    this.dirty = false;
    this.parts.update(this.camera, this.viewHeight, this.stats.interacting && this.adaptive && this.quality.lowDetail);
    if (this.shadeEpoch !== this.parts.placementEpoch) { this.shadeEpoch = this.parts.placementEpoch; this.shade.setFootprints(this.parts.footprints()); }
    if (VP_SCENE[this.scheme].contactShade > 0) this.shade.update(this.renderer);
    this.renderer.render(this.scene, this.camera);
    if (this.stats.interacting && this.adaptive && this.motionAA) this.measureMotionCost(t0);
    const now = performance.now();
    const s = this.stats;
    s.framesDrawn++;
    s.lastFrameMs = now - t0;
    s.triangles = this.parts.drawnTriangles;
    s.instances = this.parts.instanceCount;
    s.pixelRatio = this.renderer.getPixelRatio();
    if (s.interacting || this.continuous) {
      // frame-to-frame time while interacting includes GPU time (rAF waits on it)
      // frames follow the pointer, so a pause in the gesture is not a slow frame
      const dt = this.lastFrameAt ? now - this.lastFrameAt : 0;
      if (dt > 0 && dt < IDLE_GAP_MS) {
        this.recent.push(dt);
        if (this.recent.length > 30) this.recent.shift();
        s.interactiveFps = QualityGovernor.fps(this.recent);
        if (this.adaptive && this.quality.sample(dt)) this.setPixelRatio(this.quality.pixelRatio);
      }
    }
    this.lastFrameAt = now;
    for (const fn of this.statsListeners) fn(s);
    for (const fn of this.cameraListeners) fn();
    // Only the benchmark redraws without a cause. A gesture draws on each change event: redrawing
    // regardless queued 2–3 GPU frames behind the pointer on integrated GPUs (?bench drag 64/121 ms).
    if (this.continuous) this.invalidate();
    if (!this.looksWarm && s.instances > 0) this.warmLooks();
    else if (this.looksWarm && this.warmedAt !== this.parts.syncCount && !this.warmingParts) this.warmParts();
  };

  /** Cost of a frame drawn while moving, up to GPU done; past MOTION_AA_MS (median of 8) smoothing pauses in gestures. */
  private measureMotionCost(t0: number) {
    const device = (this.renderer.backend as unknown as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }).device;
    if (!device) return;
    void device.queue.onSubmittedWorkDone().then(() => {
      if (!this.motionAA) return;
      this.motionCosts.push(performance.now() - t0);
      if (this.motionCosts.length < 8) return;
      const sorted = [...this.motionCosts].sort((a, b) => a - b);
      this.motionCosts = [];
      if (sorted[4] <= MOTION_AA_MS) return;
      this.motionAA = false;
      if (this.stats.interacting) { this.setSamples(0); this.invalidate(); }
    });
  }

  /** The other looks' programs are built (or being built), once per viewport. */
  private looksWarm = false;
  private lookStandIns: THREE.InstancedMesh[] = [];
  /**
   * Once parts are drawn, build the Wireframe and X-ray programs at idle, one look per idle slot: their stand-ins
   * (parts.lookStandIns, scaled to nothing) are drawn in one ordinary frame, so the renderer caches exactly what the
   * real meshes look up when the look changes, and the first switch draws at once instead of stalling on a shader
   * build (269 ms for the first Wireframe on Max's laptop). `compileAsync` did not help: it caches under a different
   * render context, and the first switch still built its nodes.
   */
  private warmLooks() {
    this.looksWarm = true;
    const looks = ['wireframe', 'xray', 'solid'] as const;
    const step = (i: number) => idle(() => {
      if (i >= looks.length) { this.warmParts(); return; }
      const standIns = this.parts.lookStandIns(looks[i]);
      if (!standIns) { this.looksWarm = false; return; }
      for (const o of standIns) this.parts.root.add(o);
      try { this.renderer.render(this.scene, this.camera); } catch { /* a look that fails to build fails again when chosen, with its own error */ }
      // taken out of the scene but not disposed: disposing them would drop the cached builds they hold (the
      // renderer frees a build when its last user goes), and they are a few bytes each
      for (const o of standIns) this.parts.root.remove(o);
      this.lookStandIns.push(...standIns);
      this.invalidate(); // the warm frame drew the scene as it was: draw it again as it is
      step(i + 1);
    });
    step(0);
  }

  /**
   * Per-object setup of every look and detail level, a few meshes per idle slot (parts.ts `warmLook`), so a look
   * switch or a zoom only draws. Each slot draws the chunk, then the scene as it is, in the same task: only the second
   * frame is shown. Runs again when the drawn parts change; waits while the camera or a gizmo moves.
   */
  private warmingParts = false;
  private warmedAt = -1;
  private warmParts() {
    if (this.warmingParts) return;
    this.warmingParts = true;
    this.warmedAt = this.parts.syncCount;
    const step = () => idle((left) => {
      if (this.lost || !this.ready) { this.warmingParts = false; return; }
      if (this.stats.interacting) { step(); return; }
      // as many chunks as the idle slot has room for, then the scene as it is, once
      let drew = false;
      do {
        const look = WARM_ORDER.find((l) => this.parts.needsWarm(l));
        const restore = look && this.parts.warmLook(look, WARM_CHUNK);
        if (!restore) break;
        try { this.renderer.render(this.scene, this.camera); } catch { /* fails again, with its own error, when chosen */ }
        restore();
        drew = true;
      } while (left() > 12);
      if (!drew) { this.warmingParts = false; return; }
      this.renderer.render(this.scene, this.camera);
      step();
    });
    step();
  }
}
