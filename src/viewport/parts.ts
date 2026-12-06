/**
 * Draws parts as instanced meshes with per-part level of detail (SPIKES.md §1).
 * Each part has one InstancedMesh per LOD level; every frame that is drawn, each
 * instance goes to the level that fits its size on screen (coarser only while interacting with slow frames).
 */
import * as THREE from 'three/webgpu';
import { uniform, positionWorld, vec3, float, mix, step, max, min, fract, length, select, clamp, screenCoordinate, varying, fwidth, smoothstep, abs, vertexIndex, textureLoad, int, ivec2, positionLocal } from 'three/tsl';
import { wireIndices, wirePositions } from './wire-textures';
import { HEAT_TEX_WIDTH } from '../geometry/heat-textures';
import { HEIGHT_RAMP } from './view-modes';
import type { Id } from '../core/model/types';
import { heatDraw } from './heatmap';
import { VOLUME_TOL } from '../machines';
import { raycastInstances, requestBvh, requestBvhIdle, dropBvh } from './pick';

import { VP, VP_SCENE, VP_STATE, type VpScheme } from './colors';
import { cutLineActive, cutLineMaterial, setCutLineColor, setCutLinePlanes } from './section-line';
import { outlineMaterial, outlineNormals, setOutlineScale, warmOutlineNormals } from './outline';
import { CutFaces, hatchColor, type FaceCompute } from './cut-faces';
import type { FaceItem } from '../geometry/section-faces';

// part shades and the selection colour follow the viewport background (setPartScheme)
let PALETTE: THREE.Color[] = VP_SCENE.dark.parts.map((c) => new THREE.Color(c));
/** Outline colours per state (docs/design-system.md, "States on parts"): selected, the active copy of several, hovered. */
const OUTLINE = { selected: new THREE.Color(), active: new THREE.Color(), hover: new THREE.Color(), sibling: new THREE.Color() };
/** Bumped whenever every part's shade changes (scheme, colour by height): instance colours must be written again. */
let shadeEpoch = 0;
export function setPartScheme(s: VpScheme) {
  shadeEpoch++;
  PALETTE = VP_SCENE[s].parts.map((c) => new THREE.Color(c));
  const sel = new THREE.Color(VP_SCENE[s].selected);
  OUTLINE.selected.copy(sel);
  OUTLINE.active.copy(sel).lerp(WHITE, VP_STATE.activeLift);
  OUTLINE.hover.copy(sel).lerp(new THREE.Color(VP_SCENE[s].bg), VP_STATE.hoverFade);
  OUTLINE.sibling.copy(sel).lerp(new THREE.Color(VP_SCENE[s].bg), VP_STATE.siblingFade);
  DIM_TO.set(VP_SCENE[s].bg);
  setCutLineColor(VP_SCENE[s].cutLine);
}
/** Where a copy a preview leaves alone fades to (the scene background), and which copies those are now. */
const DIM_TO = new THREE.Color();
let dimmed: ReadonlySet<Id> = new Set();
const OUTSIDE = new THREE.Color(VP.error);
const WHITE = new THREE.Color('#ffffff');
setPartScheme('dark');

/**
 * Build volume for the fragment shader. Out of volume is shown on the material that sticks out, nowhere else
 * (docs/design-system.md, viewport rule "Mark the region, not the part"): the part keeps its shade, the surface
 * outside the volume is a step darker with a fine red hatch, and a thin red line runs where the surface crosses
 * the wall. Box, or cylinder by radius. Shared by every part.
 */
const vol = {
  on: uniform(0),
  min: uniform(new THREE.Vector3()),
  max: uniform(new THREE.Vector3()),
  cylinder: uniform(0),
};
const EPS = VOLUME_TOL; // the check's tolerance: a face lying on the wall (or the plate) is inside, here and in the issue
/** Out-of-volume look: shade factor for the material outside, hatch period and line share in screen pixels. */
export const OUTSIDE_LOOK = { shade: 0.62, period: 7, line: 0.24, wall: 1.4 } as const;
function outsideNodes() {
  // centroid sampling: with MSAA, an edge pixel's centre can lie outside its triangle, and the extrapolated position
  // dipped below the plate, which drew a red fringe along the bottom edge of every part resting on it
  const p = varying(positionWorld, 'vVolumePos').setInterpolation('perspective', 'centroid');
  const below = max(vol.min.sub(p), vec3(0)), above = max(p.sub(vol.max), vec3(0));
  const boxOut = step(EPS, max(max(below.x, below.y), max(max(below.z, above.x), max(above.y, above.z))));
  const centre = vol.min.xy.add(vol.max.xy).mul(0.5);
  const r = vol.max.x.sub(vol.min.x).mul(0.5);
  const radial = length(p.xy.sub(centre)).sub(r);
  const cylOut = max(step(EPS, radial), max(step(EPS, vol.min.z.sub(p.z)), step(EPS, p.z.sub(vol.max.z))));
  const cyl = vol.cylinder.greaterThan(0.5);
  const out = select(cyl, cylOut, boxOut).mul(vol.on);
  // signed distance to the walls and the top (not the plate: every part touches the plate), 0 where the surface
  // crosses them; the line is about OUTSIDE_LOOK.wall pixels wide at any zoom. Faces lying in a wall plane get none.
  const boxWall = max(max(max(vol.min.x.sub(p.x), p.x.sub(vol.max.x)), max(vol.min.y.sub(p.y), p.y.sub(vol.max.y))), p.z.sub(vol.max.z));
  const d = select(cyl, max(radial, p.z.sub(vol.max.z)), boxWall);
  const w = fwidth(d);
  const wall = float(1).sub(smoothstep(float(0), w.mul(OUTSIDE_LOOK.wall), abs(d))).mul(step(1e-5, w)).mul(vol.on);
  return { out, wall };
}
/** Colour by height (view-mode registry): a ramp on world Z from the plate to the top of the build. 0 = off. */
const heightTop = uniform(0);
const rampColor = (hex: string) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };
function heightNode() {
  const t = clamp(positionWorld.z.div(max(heightTop, float(1))), 0, 1);
  const [a, b, c] = HEIGHT_RAMP.map(rampColor);
  const ramp = mix(mix(a, b, clamp(t.mul(2), 0, 1)), c, clamp(t.mul(2).sub(1), 0, 1));
  return mix(vec3(1), ramp, step(0.5, heightTop));
}
function outsideMaterial() {
  return partShading(new THREE.MeshStandardNodeMaterial({ color: '#ffffff', roughness: 0.7, metalness: 0, flatShading: true }));
}
/** The part shade, colour by height and out-of-volume marks, on any part material (solid, X-ray, wireframe). */
function partShading<M extends THREE.MeshStandardNodeMaterial>(m: M): M {
  const { out, wall } = outsideNodes();
  const base = heightNode();
  // fine diagonal hatch in screen pixels (like the section caps): the same density at any zoom, no aliasing far away
  const hatch = step(1 - OUTSIDE_LOOK.line, fract(screenCoordinate.x.add(screenCoordinate.y).div(OUTSIDE_LOOK.period))).mul(out);
  const ink = max(hatch, wall);
  const err = vec3(OUTSIDE.r, OUTSIDE.g, OUTSIDE.b);
  // the instance colour multiplies colorNode; emissive keeps the red lines readable on shaded faces
  m.colorNode = mix(mix(base, base.mul(OUTSIDE_LOOK.shade), out), err, ink.mul(0.7));
  m.emissiveNode = err.mul(ink.mul(0.45));
  return m;
}

/** Set the volume the shader checks against (undefined = unknown volume, nothing is shaded). */
export function setShaderVolume(v: { min: [number, number, number]; max: [number, number, number]; cylinder: boolean } | undefined) {
  vol.on.value = v ? 1 : 0;
  if (!v) return;
  vol.min.value.set(...v.min);
  vol.max.value.set(...v.max);
  vol.cylinder.value = v.cylinder ? 1 : 0;
}

/** Selected triangles (full detail) above which selected copies follow the normal detail levels; outlines double them. */
export const OUTLINE_BUDGET = 1_500_000;
/** Triangles Wireframe draws as lines at most, while coarser levels exist (each part steps down together). */
export const WIRE_BUDGET = 250_000;
/** Projected radius in pixels above which a level is used at rest; index = level. */
const REST_PX = [90, 25];
/** While interacting with slow frames (quality.ts), detail is reduced: full detail only for very large parts. */
const MOVE_PX = [600, 140];

export interface PartGpu { positions: Float32Array; lods: Uint32Array[]; center: THREE.Vector3; radius: number }
export interface InstanceDraw { id: Id; matrix: THREE.Matrix4; selected: boolean; active?: boolean; hidden?: boolean; tint?: string }
const HIGHLIGHT: string = VP.affected;

/** How the parts are drawn outside the heatmap. */
export type PartLook = 'solid' | 'wireframe' | 'xray';
const XRAY_OPACITY = 0.28;

/**
 * Section caps: the part's own shade (instance colour), a step darker, with a fine diagonal hatch in screen space,
 * the drafting convention for "cut material". Unlit, so the cut reads as one flat face. No hue: a cut is not a state.
 */
function capMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  m.colorNode = hatchColor(); // the same hatch as the real cut faces (cut-faces.ts), so where both draw they match
  return m;
}
let CAP_MATERIAL: THREE.MeshBasicNodeMaterial | undefined;

/**
 * One part material per look (solid, wireframe, X-ray) for every part: the shade comes from the instance colour and
 * the volume and height uniforms are shared, so a material per part only multiplied node builds and pipelines
 * (300 distinct parts = 300 materials). One material per look, not one material re-flagged: changing a material's
 * flags (needsUpdate) threw its node build away, so every look switch rebuilt it (73 ms each on Max's laptop);
 * a material per look keeps each build, and `warmLooks` builds the ones not shown yet at idle.
 */
const PART_MATERIALS: Partial<Record<PartLook, THREE.MeshStandardNodeMaterial>> = {};
export function partMaterial(look: PartLook = 'solid') {
  let m = PART_MATERIALS[look];
  if (m) return m;
  m = outsideMaterial();
  m.wireframe = look === 'wireframe';
  m.transparent = look === 'xray';
  m.opacity = look === 'xray' ? XRAY_OPACITY : 1;
  m.depthWrite = look !== 'xray';
  m.side = look === 'xray' ? THREE.DoubleSide : THREE.FrontSide;
  return (PART_MATERIALS[look] = m);
}

/** Half the wireframe line width in pixels (each side of an edge draws its half). */
const WIRE_HALF_PX = 0.35;
/** Barycentric change per pixel above which a triangle counts as dense (under ~2 px across). */
const WIRE_DENSE = 0.5;
const texelAt = (i: ReturnType<typeof int>) => ivec2(i.mod(HEAT_TEX_WIDTH), i.div(HEAT_TEX_WIDTH));
/**
 * Wireframe as triangles that keep only the pixels next to an edge (src/viewport/wire-textures.ts): one non-indexed
 * draw of 3 vertices per triangle, corners pulled from textures, the corner number giving the barycentric
 * coordinate. Same shading as the solid part, so colour modes and out-of-volume marks show in Wireframe too.
 */
class WireMaterial extends THREE.MeshStandardNodeMaterial {
  constructor(private pos: THREE.DataTexture, private idx: THREE.DataTexture) {
    super({ color: WHITE, roughness: 0.7, metalness: 0, flatShading: true, side: THREE.DoubleSide }); // back edges show through, as GPU lines drew them
    partShading(this);
    const corner = int(vertexIndex).mod(3);
    const bary = varying(vec3(select(corner.equal(0), 1, 0), select(corner.equal(1), 1, 0), select(corner.equal(2), 1, 0)), 'vWireBary');
    const fw = max(fwidth(bary), vec3(1e-6));
    const px = bary.div(fw);
    const edge = min(px.x, min(px.y, px.z)).lessThan(WIRE_HALF_PX);
    // triangles a few pixels across are all edge: keep every other pixel there, so a dense mesh reads as a fine
    // mesh (as GPU lines drew it), not as a solid part
    const dense = max(fw.x, max(fw.y, fw.z)).greaterThan(WIRE_DENSE);
    const checker = fract(screenCoordinate.x.add(screenCoordinate.y).floor().mul(0.5)).lessThan(0.25);
    this.maskNode = edge.and(dense.not().or(checker));
  }
  setupPosition(builder: Parameters<THREE.MeshStandardNodeMaterial['setupPosition']>[0]) {
    const v = int(textureLoad(this.idx, texelAt(int(vertexIndex))).x);
    positionLocal.assign(textureLoad(this.pos, texelAt(v)).xyz);
    return super.setupPosition(builder);
  }
}

/** What a pickable mesh under the layer's root draws: its part and detail level (caps share their level's tag). */
interface PickTag { draw: PartDraw; level: number; heat?: boolean; wire?: boolean }
const pickTag = (o: THREE.Object3D) => o.userData.pick as PickTag | undefined;

class PartDraw {
  readonly levels: THREE.InstancedMesh[] = [];
  /** The look its meshes are drawn with (their material). */
  private look: PartLook = 'solid';
  /** Section caps: each level drawn again, back faces only, flat; where a plane cuts a part you look at its inside. */
  private caps: THREE.InstancedMesh[] = [];
  readonly ids: Id[][] = [];          // per level: instance index -> instance id (for picking)
  instances: InstanceDraw[] = [];
  private colorIndex: number;
  get colourIndex() { return this.colorIndex; }
  /** This part's neutral shade in the current viewport scheme. */
  get color() { return PALETTE[this.colorIndex % PALETTE.length]; }
  private capacity = 0;
  private geoms: THREE.BufferGeometry[] = [];
  private scales: number[] = [];
  private highlight?: THREE.InstancedMesh;
  private heat?: THREE.InstancedMesh;
  private tints: (THREE.Color | undefined)[] = [];
  /** Outline twins per level: same index and positions plus smooth normals, only the outlined copies. */
  private outlines: THREE.InstancedMesh[] = [];
  /** Wireframe twins per level (WireMaterial), sharing the level's instance buffers; made on first use. */
  private wires: (THREE.InstancedMesh | undefined)[] = [];
  private wirePos?: THREE.DataTexture;
  /**
   * What the level meshes' instance buffers hold now: the detail level of each copy (255 = hidden), and whether the
   * matrices, tints or shades changed since. Unchanged buffers are not uploaded again: writing them every frame cost
   * half of a frame's script with 150 parts, on every hover and camera move.
   */
  private written?: { levels: Uint8Array; epoch: number };
  private dirty = true;

  constructor(readonly root: THREE.Group, readonly gpu: PartGpu, colorIndex: number, readonly meshId: Id) {
    this.colorIndex = colorIndex;
    const pos = new THREE.BufferAttribute(gpu.positions, 3);
    for (const idx of gpu.lods) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', pos);
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.boundingSphere = new THREE.Sphere(gpu.center.clone(), gpu.radius);
      this.geoms.push(g);
    }
    warmOutlineNormals(meshId); // ready before the first hover or click on this part
  }

  setInstances(list: InstanceDraw[]) {
    this.instances = list;
    this.scales = list.map((i) => i.matrix.getMaxScaleOnAxis());
    this.tints = list.map((i) => (i.tint ? new THREE.Color(i.tint) : undefined));
    this.dirty = true;
    if (list.length > this.capacity) this.grow(Math.max(list.length, this.capacity * 2, 4));
  }

  private grow(cap: number) {
    this.dropWires(false);
    for (const m of this.levels) { this.root.remove(m); m.dispose(); }
    this.levels.length = 0; this.ids.length = 0;
    this.setCaps(false);
    this.capacity = cap;
    for (const g of this.geoms) {
      const m = new THREE.InstancedMesh(g, partMaterial(this.look), cap);
      m.count = 0;
      m.frustumCulled = false; // bounds change with instances; the whole build is usually in view
      m.setColorAt(0, this.color);
      m.userData.pick = { draw: this, level: this.levels.length } satisfies PickTag;
      this.root.add(m);
      this.levels.push(m);
      this.ids.push([]);
    }
    this.dirty = true;
  }

  private capsOn = false;
  /** The heatmap's cap: the part's grey hatch where a plane cuts it, as in every other colour mode. */
  private heatCap?: THREE.InstancedMesh;
  private syncHeatCap() {
    const h = this.heat;
    const want = this.capsOn && !!h?.visible && h.count > 0;
    if (!want) { if (this.heatCap) this.heatCap.visible = false; return; }
    if (!this.heatCap || this.heatCap.instanceMatrix !== h!.instanceMatrix) {
      if (this.heatCap) { this.root.remove(this.heatCap); this.heatCap.dispose(); }
      const c = new THREE.InstancedMesh(this.geoms[0], CAP_MATERIAL ??= capMaterial(), h!.instanceMatrix.count);
      c.instanceMatrix = h!.instanceMatrix;
      for (let i = 0; i < c.count; i++) c.setColorAt(i, this.color); // every copy of a part has its shade
      c.frustumCulled = false;
      c.raycast = () => {}; // the heatmap mesh picks for this part
      this.root.add(c);
      this.heatCap = c;
      this.heatCapEpoch = -1;
    }
    const c = this.heatCap;
    if (this.heatCapEpoch !== shadeEpoch) { for (let i = 0; i < c.instanceMatrix.count; i++) c.setColorAt(i, this.color); c.instanceColor!.needsUpdate = true; this.heatCapEpoch = shadeEpoch; }
    c.count = h!.count;
    c.visible = true;
  }
  private heatCapEpoch = -1;

  /** Cut line twins (src/viewport/section-line.ts): one per drawn mesh, sharing its geometry and matrices. */
  private cutLines: THREE.InstancedMesh[] = [];
  private syncCutLines() {
    const heat = !!this.heat?.visible;
    const srcs = !cutLineActive() ? [] : heat ? [this.heat!] : this.levels;
    if (this.cutLines.length !== srcs.length || this.cutLines.some((t, k) => t.instanceMatrix !== srcs[k].instanceMatrix)) {
      for (const t of this.cutLines) { this.root.remove(t); t.dispose(); }
      this.cutLines = srcs.map((m, k) => {
        const t = new THREE.InstancedMesh(heat ? this.geoms[0] : this.geoms[k], cutLineMaterial(), m.instanceMatrix.count);
        t.instanceMatrix = m.instanceMatrix;
        t.frustumCulled = false;
        t.raycast = () => {};
        t.renderOrder = 1;
        this.root.add(t);
        return t;
      });
    }
    this.cutLines.forEach((t, k) => { t.count = srcs[k].count; });
  }

  /** Show or drop the cap twins; they share each level's geometry and instance matrices. */
  setCaps(on: boolean) {
    if (on && !this.caps.length) {
      this.caps = this.levels.map((m) => {
        const c = new THREE.InstancedMesh(m.geometry, CAP_MATERIAL ??= capMaterial(), this.capacity);
        c.instanceMatrix = m.instanceMatrix;
        c.instanceColor = m.instanceColor; // the part's shade (or selection), darkened by the cap material
        c.frustumCulled = false;
        c.userData.pick = (m.userData.pick as PickTag);
        // pickable: where the section cuts a part, its cap is what you see and click (back faces only)
        this.root.add(c);
        return c;
      });
    } else if (!on && this.caps.length) {
      for (const c of this.caps) this.root.remove(c);
      this.caps = [];
    }
  }

  /** The wireframe twin of a level: same instance buffers, triangles pulled from textures (WireMaterial). */
  private wireAt(level: number): THREE.InstancedMesh {
    let w = this.wires[level];
    if (w) return w;
    const m = this.levels[level];
    this.wirePos ??= wirePositions(this.gpu.positions);
    const triangles = this.gpu.lods[level].length / 3;
    const g = new THREE.BufferGeometry();
    g.setDrawRange(0, triangles * 3);
    g.boundingSphere = new THREE.Sphere(this.gpu.center.clone(), this.gpu.radius);
    w = new THREE.InstancedMesh(g, new WireMaterial(this.wirePos, wireIndices(this.gpu.lods[level])), this.capacity);
    w.instanceMatrix = m.instanceMatrix;
    w.instanceColor = m.instanceColor;
    w.frustumCulled = false;
    // picked through the level's own geometry and its BVH (pickGeometry): this one has no vertex buffer
    w.userData.pick = { draw: this, level, wire: true } satisfies PickTag;
    this.root.add(w);
    return (this.wires[level] = w);
  }
  /** Free the wireframe twins (all: textures too). */
  private dropWires(all: boolean) {
    for (const w of this.wires) if (w) {
      this.root.remove(w);
      const mat = w.material as WireMaterial;
      (mat as unknown as { idx: THREE.Texture }).idx.dispose();
      mat.dispose(); w.geometry.dispose(); w.dispose();
    }
    this.wires = [];
    if (all) { this.wirePos?.dispose(); this.wirePos = undefined; }
  }

  /** The outline twin of a level (made once the mesh's normals have arrived; undefined until then). */
  private outlineAt(level: number, ready: () => void): THREE.InstancedMesh | undefined {
    const cap = Math.max(4, this.instances.length);
    let o = this.outlines[level];
    if (o && o.instanceMatrix.count >= cap) return o;
    const normal = outlineNormals(this.meshId, ready);
    if (!normal) return undefined;
    if (o) { this.root.remove(o); o.geometry.dispose(); o.dispose(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.geoms[level].getAttribute('position'));
    g.setAttribute('normal', normal);
    g.setIndex(this.geoms[level].getIndex());
    g.boundingSphere = this.geoms[level].boundingSphere;
    o = new THREE.InstancedMesh(g, outlineMaterial(this.look), cap);
    o.frustumCulled = false;
    o.raycast = () => {}; // a state mark, not the part: picking goes through the part itself
    o.count = 0;
    this.root.add(o);
    return (this.outlines[level] = o);
  }

  /** Assign instances to LOD levels for this camera. Returns drawn triangles. */
  /**
   * Each copy's detail level for this camera (255 = hidden). `coarser` steps every copy that many levels down
   * (Wireframe's line budget), selected copies included.
   */
  levelsFor(camera: THREE.PerspectiveCamera, pxPerUnitAtDist1: number, interacting: boolean, forceLevel: number | undefined, fullDetailSelected: boolean, coarser = 0): Uint8Array {
    const nLevels = this.levels.length;
    const thresholds = interacting ? MOVE_PX : REST_PX;
    const c = new THREE.Vector3();
    const levelOf = new Uint8Array(this.instances.length).fill(255);
    this.instances.forEach((inst, k) => {
      if (inst.hidden) return;
      let level = nLevels - 1;
      if (forceLevel !== undefined) level = Math.min(forceLevel, nLevels - 1);
      else if (nLevels > 1) {
        c.copy(this.gpu.center).applyMatrix4(inst.matrix);
        const dist = Math.max(1e-3, c.distanceTo(camera.position));
        const px = (this.gpu.radius * this.scales[k] / dist) * pxPerUnitAtDist1;
        level = thresholds.findIndex((t) => px >= t);
        if (level < 0 || level >= nLevels) level = nLevels - 1;
        if (inst.selected && fullDetailSelected) level = 0; // selected parts at full detail, within the budget
        level = Math.min(level + coarser, nLevels - 1);
      }
      levelOf[k] = level;
    });
    return levelOf;
  }

  /** Triangles drawn for these levels (levelsFor). */
  trianglesAt(levelOf: Uint8Array): number {
    let n = 0;
    for (const l of levelOf) if (l !== 255) n += this.gpu.lods[l].length / 3;
    return n;
  }

  /** Draw this frame (`draw`), then the section's heatmap cap and cut lines over whatever it drew. */
  update(...args: Parameters<PartDraw['draw']>): number {
    const tris = this.draw(...args);
    this.syncHeatCap();
    this.syncCutLines();
    return tris;
  }

  private draw(camera: THREE.PerspectiveCamera, pxPerUnitAtDist1: number, interacting: boolean, forceLevel?: number, heatmap = false, look: PartLook = 'solid', caps = false, hovered: ReadonlySet<Id> = new Set(), fullDetailSelected = true, ready: () => void = () => {}, siblings: ReadonlySet<Id> = new Set(), coarser = 0): number {
    // caps only where the cut would otherwise look hollow: in Solid. Wireframe and X-ray show the inside anyway
    // (caps there fill every part with its back faces). The heatmap draws its own mesh, with its own cap (heatCap).
    this.setCaps(caps && look === 'solid' && this.levels.length > 0);
    this.capsOn = caps && look === 'solid';
    if (look !== this.look) {
      this.look = look;
      const pm = partMaterial(look), om = outlineMaterial(look);
      for (const m of this.levels) m.material = pm;
      for (const o of this.outlines) if (o) o.material = om;
    }
    const outlined: { level: number; k: number; color: THREE.Color }[] = [];
    const mark = (inst: InstanceDraw, k: number, level: number) => {
      const color = inst.active ? OUTLINE.active : inst.selected ? OUTLINE.selected : hovered.has(inst.id) ? OUTLINE.hover : siblings.has(inst.id) ? OUTLINE.sibling : undefined;
      if (color) outlined.push({ level, k, color });
    };
    if (heatmap) {
      const tris = this.updateHeat();
      if (tris >= 0) for (const w of this.wires) if (w) { w.visible = false; w.count = 0; }
      // marks over the heatmap too: a preview's green (repair, cut) must show in every colour mode
      if (tris >= 0) { this.placeHighlight(); this.instances.forEach((inst, k) => { if (!inst.hidden) mark(inst, k, 0); }); return tris + this.drawOutlines(outlined, ready); }
    }
    if (this.heat) { this.heat.visible = false; this.heat.count = 0; }
    const nLevels = this.levels.length;
    const counts = new Array(nLevels).fill(0);
    const tmp = new THREE.Color();
    const levelOf = this.levelsFor(camera, pxPerUnitAtDist1, interacting, forceLevel, fullDetailSelected, coarser);
    const w = this.written;
    const write = this.dirty || !w || w.epoch !== shadeEpoch || w.levels.length !== levelOf.length || levelOf.some((l, k) => l !== w.levels[k]);
    for (const ids of this.ids) ids.length = 0;
    this.instances.forEach((inst, k) => {
      const level = levelOf[k];
      if (level === 255) return;
      const i = counts[level]++;
      if (write) {
        const m = this.levels[level];
        m.setMatrixAt(i, inst.matrix);
        tmp.copy(this.tints[k] ?? (heightTop.value > 0 ? WHITE : this.color));
        if (dimmed.has(inst.id)) tmp.lerp(DIM_TO, VP_STATE.previewDim);
        // selection and hover never change the shade (it carries the colour mode): they are an outline around the copy
        m.setColorAt(i, tmp);
      }
      mark(inst, k, level);
      this.ids[level].push(inst.id);
    });
    if (write) { this.written = { levels: levelOf, epoch: shadeEpoch }; this.dirty = false; }
    this.placeHighlight();
    let tris = 0;
    this.levels.forEach((m, l) => {
      m.count = counts[l];
      if (counts[l]) requestBvhIdle(m.geometry); // ready before the first hover over it
      if (write) {
        m.instanceMatrix.needsUpdate = true;
        m.boundingSphere = null; // recomputed on demand for picking
        m.boundingBox = null;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      if (this.caps[l]) this.caps[l].count = counts[l];
      // Wireframe: the level's triangles drawn by WireMaterial instead of GPU lines (wire-textures.ts)
      const wire = look === 'wireframe' && counts[l] > 0 ? this.wireAt(l) : this.wires[l];
      if (wire) { wire.count = look === 'wireframe' ? counts[l] : 0; wire.visible = wire.count > 0; }
      m.visible = look !== 'wireframe';
      tris += counts[l] * this.gpu.lods[l].length / 3;
    });
    return tris + this.drawOutlines(outlined, ready);
  }

  /** The highlight overlay (issue triangles, preview marks) on every drawn copy, whichever way the part is drawn. */
  private placeHighlight() {
    const h = this.highlight;
    if (!h) return;
    let n = 0;
    for (const inst of this.instances) if (!inst.hidden && n < h.instanceMatrix.count) h.setMatrixAt(n++, inst.matrix);
    h.count = n;
    h.instanceMatrix.needsUpdate = true;
  }

  /** Copies drawn with an outline now (smoke tests). */
  get outlinedCount() { return this.outlines.reduce((n, o) => n + (o?.count ?? 0), 0); }

  /** Fill the outline twins with the outlined copies, each at its copy's level. Returns drawn triangles. */
  private drawOutlines(list: { level: number; k: number; color: THREE.Color }[], ready: () => void): number {
    const counts = Array.from({ length: this.geoms.length }, () => 0);
    for (const { level, k, color } of list) {
      const o = this.outlineAt(level, ready);
      if (!o) continue;
      const i = counts[level]++;
      o.setMatrixAt(i, this.instances[k].matrix);
      o.setColorAt(i, color);
    }
    let tris = 0;
    this.outlines.forEach((o, l) => {
      if (!o) return;
      o.count = counts[l];
      o.instanceMatrix.needsUpdate = true;
      if (o.instanceColor) o.instanceColor.needsUpdate = true;
      tris += counts[l] * this.gpu.lods[l].length / 3;
    });
    return tris;
  }

  /** The full-detail geometry (part space). */
  get full() { return this.geoms[0]; }
  /** The coarsest detail level's geometry (hover picks against it until a level's BVH is ready). */
  get coarsest() { return this.geoms[this.geoms.length - 1]; }
  /** The geometry a level mesh, cap or heatmap is picked against (the heatmap: the full-detail level). */
  pickGeometry(o: THREE.InstancedMesh, tag: PickTag) { return tag.heat ? this.full : tag.wire ? this.geoms[tag.level] : o.geometry; }

  /**
   * Thickness heatmap: full detail, drawn by vertex pulling (heatmap.ts), no LOD in this mode. Picking uses the
   * part's own full-detail mesh with the heatmap's instance matrices, since the heatmap mesh has no vertex buffer.
   */
  private updateHeat(): number {
    const hd = heatDraw(this.meshId);
    if (!hd) return -1; // until the textures arrive, keep drawing the normal mesh
    for (const m of this.levels) m.count = 0;
    if (!this.heat || this.heat.geometry !== hd.geometry || this.heat.instanceMatrix.count < this.instances.length) {
      if (this.heat) { this.root.remove(this.heat); this.heat.dispose(); }
      const heat = new THREE.InstancedMesh(hd.geometry, hd.material, Math.max(4, this.instances.length));
      heat.frustumCulled = false;
      // picked through the full-detail geometry and its BVH (PartLayer.rayHits), never three's own raycast: the
      // heatmap mesh has no vertex buffer, and testing every triangle cost ~70 ms per hover on a 1M part
      heat.userData.pick = { draw: this, level: 0, heat: true } satisfies PickTag;
      this.heat = heat;
      this.root.add(heat);
    }
    const h = this.heat;
    h.visible = true;
    let n = 0;
    for (const inst of this.instances) if (!inst.hidden) h.setMatrixAt(n++, inst.matrix);
    h.count = n;
    h.instanceMatrix.needsUpdate = true;
    h.boundingSphere = null;
    return n * hd.triangles;
  }

  /** Overlay triangles (issue locations) on every instance of this part, drawn on top. */
  private highlightSrc?: Uint32Array;
  setHighlight(triangles: Uint32Array | undefined, color = HIGHLIGHT) {
    if (triangles === this.highlightSrc && (!this.highlight || this.highlight.instanceMatrix.count >= this.instances.length)) return;
    this.highlightSrc = triangles;
    if (this.highlight) { this.root.remove(this.highlight); this.highlight.geometry.dispose(); (this.highlight.material as THREE.Material).dispose(); this.highlight.dispose(); this.highlight = undefined; }
    if (!triangles || !triangles.length) return;
    const src = this.gpu.lods[0];
    const idx = new Uint32Array(triangles.length * 3);
    for (let k = 0; k < triangles.length; k++) { const t = triangles[k] * 3; idx[k * 3] = src[t]; idx[k * 3 + 1] = src[t + 1]; idx[k * 3 + 2] = src[t + 2]; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.geoms[0].getAttribute('position'));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(this.gpu.center.clone(), this.gpu.radius);
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9 });
    const h = new THREE.InstancedMesh(g, mat, Math.max(1, this.instances.length));
    h.frustumCulled = false;
    h.renderOrder = 10;
    h.raycast = () => {}; // overlays are not pickable
    this.root.add(h);
    this.highlight = h;
  }

  dispose() {
    this.setHighlight(undefined);
    if (this.heat) { this.root.remove(this.heat); this.heat.dispose(); } // geometry and material belong to heatmap.ts
    this.setCaps(false);
    if (this.heatCap) { this.root.remove(this.heatCap); this.heatCap.dispose(); }
    for (const t of this.cutLines) { this.root.remove(t); t.dispose(); }
    for (const o of this.outlines) if (o) { this.root.remove(o); o.geometry.dispose(); o.dispose(); }
    this.dropWires(true);
    for (const m of this.levels) { this.root.remove(m); m.dispose(); }
    for (const g of this.geoms) { dropBvh(g); g.dispose(); } // the material is shared by every part (partMaterial)
  }
}

/** Clipping for the section view: planes keep n·p + c ≥ 0; `intersect` clips only where every plane clips (corner cut-away). */
export interface SectionClip { planes: THREE.Plane[]; intersect: boolean }

export class PartLayer {
  /** Every part, issue highlight and heatmap mesh sits under this group, so the section clips them all. */
  readonly root = new THREE.ClippingGroup();
  private section?: SectionClip;
  private draws = new Map<Id, PartDraw>();   // keyed by meshId + partId
  drawnTriangles = 0;
  instanceCount = 0;
  /** Benchmark/debug: force every instance to one LOD level (undefined = automatic). */
  forceLevel: number | undefined;
  /** Draw the wall-thickness heatmap instead of the shaded parts. */
  heatmap = false;
  /** Solid, wireframe or X-ray. */
  look: PartLook = 'solid';
  /** LOD bias from the quality setting: > 1 keeps full detail for smaller parts on screen. */
  detail = 1;
  /** Copies under the pointer (a copy in the viewport, or every copy of a part hovered in the list). */
  private hovered: ReadonlySet<Id> = new Set();
  /** Unselected copies of a part some of whose copies are selected. */
  private siblings: ReadonlySet<Id> = new Set();
  private colorSeq = 0;

  /**
   * The exact cut faces on each section plane, from the worker (cut-faces.ts). Not under `root`: a face lies on its
   * own plane, which would clip it; each face group is clipped by the other planes instead. The viewport adds it.
   */
  readonly cutFaces: CutFaces;

  constructor(private invalidate: () => void, compute?: FaceCompute) {
    this.cutFaces = new CutFaces(invalidate, compute ?? (async () => []));
  }

  /**
   * Stand-ins for a look (a part and an outline), one copy each scaled to nothing, with the same attributes as the
   * real meshes, so drawing them once builds the node programs and pipelines the real
   * meshes will reuse when the look changes (the renderer caches them by material and attribute layout). Without
   * this the first Wireframe took 269 ms on Max's laptop. Undefined while no part is drawn.
   */
  lookStandIns(look: PartLook): THREE.InstancedMesh[] | undefined {
    const d = this.draws.values().next().value;
    if (!d) return undefined;
    const tri = (names: [string, number][]) => {
      const g = new THREE.BufferGeometry();
      for (const [n, size] of names) g.setAttribute(n, new THREE.Float32BufferAttribute(new Float32Array(3 * size), size));
      g.setIndex([0, 1, 2]);
      return g;
    };
    const src = d.coarsest;
    const partAttrs = Object.entries(src.attributes).map(([n, a]) => [n, (a as THREE.BufferAttribute).itemSize] as [string, number]);
    const out: THREE.InstancedMesh[] = [];
    const zero = new THREE.Matrix4().makeScale(0, 0, 0); // draws nothing if a frame comes while they are in the scene
    for (const [g, m] of [[tri(partAttrs), partMaterial(look)], [tri([['position', 3], ['normal', 3]]), outlineMaterial(look)]] as const) {
      const o = new THREE.InstancedMesh(g, m, 1);
      o.setMatrixAt(0, zero);
      o.setColorAt(0, WHITE);
      o.frustumCulled = false;
      o.raycast = () => {};
      out.push(o);
    }
    return out;
  }

  /** Bumped by every sync, so the viewport knows when drawn parts may need warming again. */
  syncCount = 0;
  /** Level meshes already drawn once per look by `warmLook` (their render objects exist). */
  private warmed: Partial<Record<PartLook, WeakSet<THREE.Object3D>>> = {};

  /**
   * Prepare a look's per-object render setup a few meshes at a time (viewport.ts `warmParts`). Render objects are
   * made per mesh and material the first time one is drawn: the first switch to X-ray made ~830 at once on Max's
   * laptop (300 parts, transparent both-sided = two passes per mesh; 87 ms of CPU plus GPU setup), and Wireframe's
   * line budget draws coarser levels that Solid never drew (~410). Every detail level is warmed, so zooming to a
   * level not drawn yet costs nothing either. Shows only up to `n` not-yet-warmed level meshes (at least one copy
   * each, wherever its matrix puts it) with the look's material and returns the call that puts everything back; the
   * caller draws in between and draws the scene as it is again before the browser paints, so the warm frame is
   * never seen. Undefined when every mesh is warm for that look.
   */
  needsWarm(look: PartLook): boolean {
    const done = this.warmed[look];
    for (const d of this.draws.values()) for (const m of d.levels) if (!done?.has(m)) return true;
    return false;
  }

  warmLook(look: PartLook, n: number): (() => void) | undefined {
    const done = (this.warmed[look] ??= new WeakSet());
    const pick: THREE.InstancedMesh[] = [];
    for (const d of this.draws.values()) {
      for (const m of d.levels) if (!done.has(m)) pick.push(m);
      if (pick.length >= n) break;
    }
    if (!pick.length) return undefined;
    const shown = new Set<THREE.Object3D>(pick);
    const vis = this.root.children.map((o) => o.visible);
    const saved = pick.map((m) => ({ material: m.material, count: m.count }));
    for (const o of this.root.children) o.visible = shown.has(o);
    const pm = partMaterial(look);
    for (const m of pick) { m.material = pm; m.count = Math.max(1, m.count); done.add(m); }
    return () => {
      this.root.children.forEach((o, i) => { o.visible = vis[i]; });
      pick.forEach((m, i) => { m.material = saved[i].material; m.count = saved[i].count; });
    };
  }

  /** Replace the set of drawn parts. `gpu(meshId)` returns buffers once the mesh has arrived. */
  sync(parts: { key: Id; meshId: Id; instances: InstanceDraw[] }[], gpu: (meshId: Id) => PartGpu | undefined) {
    this.syncCount++;
    const seen = new Set<Id>();
    let n = 0;
    for (const p of parts) {
      const key = `${p.key}:${p.meshId}`;
      let d = this.draws.get(key);
      const g = gpu(p.meshId);
      if (d && g && d.gpu !== g) { d.dispose(); d = new PartDraw(this.root, g, d.colourIndex, p.meshId); this.draws.set(key, d); } // new detail levels, same look
      if (!d) {
        if (!g) continue;
        d = new PartDraw(this.root, g, this.colorSeq++, p.meshId);
        this.draws.set(key, d);
      }
      d.setInstances(p.instances);
      n += p.instances.length;
      seen.add(key);
    }
    for (const [k, d] of this.draws) if (!seen.has(k)) { d.dispose(); this.draws.delete(k); }
    this.instanceCount = n;
    const h = this.placementHashNow();
    if (h !== this.placementHash) { this.placementHash = h; this.placementEpoch++; }
    this.invalidate();
  }

  /** Per part key: triangles to highlight (undefined clears). */
  setHighlights(byKey: Map<Id, Uint32Array | undefined>, colors?: Map<Id, string>) {
    for (const [k, d] of this.draws) { const pid = k.slice(0, k.indexOf(':')); d.setHighlight(byKey.get(pid), colors?.get(pid)); }
    this.invalidate();
  }

  /**
   * The surface of one copy's own mesh along rays in its part space, through the full-detail level's picking BVH
   * (microseconds per ray, nothing else in the way). Undefined until that BVH is built (it is requested here).
   * Label samples the surface under a label with it on every pointer move.
   */
  ownSurface(id: Id): ((origin: readonly number[], dir: readonly number[]) => { distance: number; normal: [number, number, number] } | undefined) | undefined {
    for (const d of this.draws.values()) {
      if (!d.instances.some((i) => i.id === id)) continue;
      const g = d.full as THREE.BufferGeometry & { boundsTree?: { raycastFirst(r: THREE.Ray, side: THREE.Side): THREE.Intersection | null } };
      if (g && !g.boundsTree) requestBvh(g); // takes a BVH already built over the same arrays at once
      if (!g?.boundsTree) return undefined;
      const bvh = g.boundsTree, ray = new THREE.Ray();
      return (o, dir) => {
        ray.origin.set(o[0], o[1], o[2]); ray.direction.set(dir[0], dir[1], dir[2]);
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
        return hit?.face ? { distance: hit.distance, normal: [hit.face.normal.x, hit.face.normal.y, hit.face.normal.z] } : undefined;
      };
    }
    return undefined;
  }

  /** Instance id for a hit on a level mesh, its section cap or the heatmap. */
  idFor(mesh: THREE.Object3D, instanceId: number): Id | undefined {
    const t = pickTag(mesh);
    if (!t) return undefined;
    return t.heat ? t.draw.instances.filter((i) => !i.hidden)[instanceId]?.id : t.draw.ids[t.level]?.[instanceId];
  }

  /**
   * Every hit of a ray on what is drawn, through one BVH per geometry (src/viewport/pick.ts), built off the main
   * thread on first use. `fast` (hover): until a geometry's BVH is ready its part's coarsest level stands in, so no
   * pointer move ever tests every triangle of a big part; those hits are listed in `rough` (their triangle ids are
   * the coarse level's). Objects that are not part meshes use their own raycast.
   */
  private rayHits(ray: THREE.Raycaster, fast: boolean, rough?: Set<THREE.Object3D>): THREE.Intersection[] {
    const hits: THREE.Intersection[] = [];
    for (const o of this.root.children) {
      if (!o.visible || !ray.layers.test(o.layers)) continue;
      const t = pickTag(o);
      if (!t) { o.raycast(ray, hits); continue; }
      const mesh = o as THREE.InstancedMesh, g = t.draw.pickGeometry(mesh, t);
      requestBvh(g);
      const coarse = fast && !(g as { boundsTree?: unknown }).boundsTree && t.draw.coarsest !== g;
      if (coarse) rough?.add(mesh);
      raycastInstances(mesh, coarse ? t.draw.coarsest : g, ray, hits);
    }
    hits.sort((a, b) => a.distance - b.distance);
    return hits;
  }

  /**
   * Copies under a ray, nearest first, each once. Only what is drawn counts: the surface as drawn (its current
   * detail level, its section cap where a plane cuts it), never a hidden mesh (three raycasts invisible objects
   * too, e.g. the heatmap after leaving that mode) and never a point the section cut away.
   */
  pick(ray: THREE.Raycaster, fast = false): Id[] {
    const hits = this.rayHits(ray, fast);
    const out: Id[] = [];
    for (const h of hits) {
      if (h.instanceId === undefined || !h.object.visible || this.isClipped(h.point)) continue;
      const id = this.idFor(h.object, h.instanceId);
      if (id && !out.includes(id)) out.push(id);
    }
    return out;
  }

  /**
   * The nearest drawn face under a ray: its copy, its normal and the hit point in part space (the mesh's own
   * coordinates), and its triangle index when the hit is on the full-detail level (the mesh's own triangle order).
   * Same path as `pick` (a BVH per drawn geometry), so it is cheap enough for hover.
   */
  pickFace(ray: THREE.Raycaster, fast = false): { id: Id; normal: [number, number, number]; point: [number, number, number]; triangle?: number } | undefined {
    const rough = new Set<THREE.Object3D>(); // tested on the coarsest level: its triangle ids are not the part's
    const hits = this.rayHits(ray, fast, rough);
    for (const h of hits) {
      if (h.instanceId === undefined || !h.object.visible || !h.face || this.isClipped(h.point)) continue;
      const id = this.idFor(h.object, h.instanceId);
      if (!id) continue;
      const m = new THREE.Matrix4();
      (h.object as THREE.InstancedMesh).getMatrixAt(h.instanceId, m);
      const p = h.point.clone().applyMatrix4(m.premultiply(h.object.matrixWorld).invert());
      const full = !rough.has(h.object) && pickTag(h.object)?.level === 0 && typeof h.faceIndex === 'number';
      return { id, normal: [h.face.normal.x, h.face.normal.y, h.face.normal.z], point: [p.x, p.y, p.z], ...(full ? { triangle: h.faceIndex! } : {}) };
    }
    return undefined;
  }

  update(camera: THREE.PerspectiveCamera, heightPx: number, interacting: boolean) {
    const pxPerUnit = this.detail * heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    let tris = 0;
    setOutlineScale(camera, heightPx);
    // selected copies stay at full detail while that is cheap; a large selection follows the normal detail levels
    let selectedTris = 0;
    for (const d of this.draws.values()) for (const i of d.instances) if (i.selected && !i.hidden) selectedTris += d.gpu.lods[0].length / 3;
    const fullDetail = selectedTris <= OUTLINE_BUDGET;
    // Wireframe draws every edge as a line, about 4× the cost of a shaded triangle on an integrated GPU (69 ms vs 18.5 ms
    // for 0.77M triangles full screen on Max's laptop): step every part down a level until the lines fit the budget
    let coarser = 0;
    if (this.look === 'wireframe' && this.forceLevel === undefined && !this.heatmap) {
      const draws = [...this.draws.values()];
      const most = Math.max(0, ...draws.map((d) => d.gpu.lods.length - 1));
      const total = (k: number) => draws.reduce((n, d) => n + d.trianglesAt(d.levelsFor(camera, pxPerUnit, interacting, undefined, fullDetail, k)), 0);
      while (coarser < most && total(coarser) > WIRE_BUDGET) coarser++;
    }
    for (const d of this.draws.values()) tris += d.update(camera, pxPerUnit, interacting, this.forceLevel, this.heatmap, this.look, !!this.section, this.hovered, fullDetail, this.invalidate, this.siblings, coarser);
    this.drawnTriangles = tris;
    // real cut faces in every look but Wireframe (it shows edges only; a filled face there would hide them)
    this.cutFaces.update(this.section, () => this.faceItems(), this.heatmap || this.look !== 'wireframe');
  }

  /** The copies drawn now (not hidden), with the matrices they are drawn at: what the cut faces slice. */
  private faceItems(): FaceItem[] {
    const out: FaceItem[] = [];
    for (const d of this.draws.values()) for (const i of d.instances) if (!i.hidden) out.push({ meshId: d.meshId, matrix: i.matrix.elements });
    return out;
  }

  /** Copies drawn with an outline now (selected and hovered; smoke tests). */
  outlinedCount() { let n = 0; for (const d of this.draws.values()) n += d.outlinedCount; return n; }

  /** The other copies of a selected part: the faintest outline (they change with Scale part, Cut and Repair). */
  setSiblings(ids: ReadonlySet<Id>) {
    if (ids.size === this.siblings.size && [...ids].every((id) => this.siblings.has(id))) return;
    this.siblings = ids;
    this.invalidate();
  }

  /** Copies a preview leaves alone: drawn faded towards the background until the set is empty again. */
  setDimmed(ids: ReadonlySet<Id>) {
    if (ids.size === dimmed.size && [...ids].every((id) => dimmed.has(id))) return;
    dimmed = ids;
    shadeEpoch++;
    this.invalidate();
  }

  /** Copies drawn faded now (smoke tests). */
  dimmedCount() { return dimmed.size; }

  /** The hovered copies: a faint outline (selected copies keep theirs). */
  setHover(ids: ReadonlySet<Id>) {
    if (ids.size === this.hovered.size && [...ids].every((id) => this.hovered.has(id))) return;
    this.hovered = ids;
    this.invalidate();
  }

  /** Colour by height up to `top` mm (undefined turns it off). */
  setHeightColour(top: number | undefined) {
    const v = top ?? 0;
    if (heightTop.value !== v) { heightTop.value = v; shadeEpoch++; this.invalidate(); }
  }

  /** Section view: clip every part by these planes and fill the cuts (undefined turns it off). */
  setSection(clip: SectionClip | undefined) {
    this.section = clip;
    this.root.clippingPlanes = clip?.planes ?? [];
    this.root.clipIntersection = !!clip?.intersect;
    this.root.enabled = !!clip;
    setCutLinePlanes(clip);
    this.invalidate();
  }

  /** Whether a world point is cut away by the section (picking skips those hits). */
  isClipped(p: THREE.Vector3): boolean {
    const c = this.section;
    if (!c || !c.planes.length) return false;
    const out = c.planes.map((pl) => pl.distanceToPoint(p) < 0);
    return c.intersect ? out.every(Boolean) : out.some(Boolean);
  }

  /**
   * Bumped by a sync that moved, added, removed or hid a copy, or swapped a part's mesh (not by selection or hover):
   * the contact shade under the parts is drawn again only then.
   */
  placementEpoch = 0;
  private placementHash = 0;
  private placementHashNow() {
    let h = 0x811c9dc5;
    const mix = (v: number) => { h = Math.imul(h ^ (Math.round(v * 256) | 0), 16777619); };
    for (const d of this.draws.values()) {
      mix(d.coarsest.id);
      for (const i of d.instances) { if (i.hidden) continue; for (const e of i.matrix.elements) mix(e); }
    }
    return h;
  }

  /** For the contact shade: each part's coarsest level and the copies drawn (hidden ones left out). */
  footprints(): { geometry: THREE.BufferGeometry; matrices: THREE.Matrix4[] }[] {
    const out: { geometry: THREE.BufferGeometry; matrices: THREE.Matrix4[] }[] = [];
    for (const d of this.draws.values()) {
      const matrices = d.instances.filter((i) => !i.hidden).map((i) => i.matrix);
      if (matrices.length) out.push({ geometry: d.coarsest, matrices });
    }
    return out;
  }

  dispose() {
    for (const d of this.draws.values()) d.dispose();
    this.draws.clear();
    this.cutFaces.dispose();
  }
}
