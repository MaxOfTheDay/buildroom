/**
 * The build plate: one opaque mesh whose fragment shader draws the fill, the 10 mm and 50 mm grid, the outline and
 * the front edge, plus a soft contact shade under the parts (contact-shade.ts).
 *
 * Why a shader and not line meshes: 1 px GL lines alias into dots and moiré as soon as the plate is seen at a low
 * angle or from far away (many lines per pixel), and they can't fade with their own density. Here every line is
 * an analytic band whose width is set in CSS pixels (so it is the same at 1×, 1.5× and 2× pixel ratios and while the
 * adaptive resolution drops), filtered by its own pixel coverage (no stair steps, no MSAA needed), and fades out
 * where its spacing on screen gets too small to read, so far grid becomes even tone instead of dots.
 *
 * The plate is background (viewport.ts PLATE_ORDER): drawn first, opaque, with no depth write or test, so parts and
 * their outlines always cover it and nothing on it can z-fight with a part's bottom face.
 */
import * as THREE from 'three/webgpu';
import { uniform, positionWorld, vec2, float, fract, abs, fwidth, clamp, smoothstep, max, min, mix, length, select, texture, step } from 'three/tsl';
import type { SceneColors } from './colors';

/** Line widths in CSS pixels and where lines start fading (their spacing on screen, CSS pixels). */
export const PLATE_LOOK = {
  minor: 1, major: 1.25, edge: 1.5,
  /** Minor lines fade out between these spacings on screen (px); major lines between a fifth of them. */
  fadeFrom: 9, fadeTo: 3.5,
} as const;

/** Colours as vec3 uniforms (linear RGB, as THREE.Color holds them). */
const col = () => uniform(new THREE.Vector3());
const setCol = (u: ReturnType<typeof col>, c: string) => { const k = new THREE.Color(c); u.value.set(k.r, k.g, k.b); };
type F = THREE.Node<'float'>;
const U = {
  centre: uniform(new THREE.Vector2()),
  half: uniform(new THREE.Vector2(200, 200)),
  cylinder: uniform(0),
  /** Renderer pixel ratio: line widths are CSS pixels times this. */
  dpr: uniform(1),
  /** 1 for a known volume; a stand-in plate draws its lines fainter. */
  known: uniform(1),
  plate: col(), minor: col(), major: col(), edge: col(), front: col(),
  /** Contact shade: darkening at full contact (0 = off), and the shade texture's plate rectangle. */
  shade: uniform(0),
};
let shadeTexture: THREE.Texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
let material: THREE.MeshBasicNodeMaterial | undefined;

/** Pixel coverage of a line `w` px wide at `d` px from its centre (a box filter; thinner than 1 px fades instead). */
const coverage = (dPx: F, w: F) => clamp(max(w, float(1)).mul(0.5).add(0.5).sub(dPx), 0, 1).mul(min(w, float(1)));

/** Grid lines every `spacing` mm: [coverage, density fade] for the lines along X and along Y. */
function grid(spacing: number, widthCss: number, fadeScale: number) {
  const g = positionWorld.xy.div(spacing);
  const fw = max(fwidth(g), vec2(1e-6));             // cells per device pixel, per axis
  const d = abs(fract(g.sub(0.5)).sub(0.5)).div(fw); // device pixels to the nearest line, per axis
  const w = float(widthCss).mul(U.dpr);
  const cssPerCell = vec2(1).div(fw.mul(U.dpr));     // CSS pixels between lines, per axis
  // fade by spacing on screen: lines closer than a few CSS pixels merge into moiré, so they give way to an even tone
  const fade = smoothstep(vec2(PLATE_LOOK.fadeTo * fadeScale), vec2(PLATE_LOOK.fadeFrom * fadeScale), cssPerCell);
  const ax = coverage(d.x, w).mul(fade.x), ay = coverage(d.y, w).mul(fade.y);
  return max(ax, ay);
}

function plateMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, depthWrite: false, depthTest: false });
  const p = positionWorld.xy;
  const q = abs(p.sub(U.centre)).sub(U.half);
  const boxSd = length(max(q, vec2(0))).add(min(max(q.x, q.y), float(0)));
  const cylSd = length(p.sub(U.centre)).sub(U.half.x);
  const cyl = U.cylinder.greaterThan(0.5);
  const sd = select(cyl, cylSd, boxSd);                       // mm, negative inside
  const inside = sd.negate().div(max(fwidth(sd), float(1e-6))); // device pixels in from the edge
  const edge = clamp(float(PLATE_LOOK.edge).mul(U.dpr).add(0.5).sub(inside), 0, 1);
  // the front edge (−Y) reads brighter: on a box the side nearest −Y, on a cylinder the arc facing −Y
  const fromFront = p.y.sub(U.centre.y.sub(U.half.y));
  const boxFront = step(fromFront, min(q.x.negate(), U.half.y.mul(2).sub(fromFront)));
  const cylFront = smoothstep(float(0.8), float(0.9), U.centre.y.sub(p.y).div(U.half.x));
  const front = select(cyl, cylFront, boxFront);
  const faint = mix(float(0.6), float(1), U.known);
  const minor = grid(10, PLATE_LOOK.minor, 1).mul(faint);
  const major = grid(50, PLATE_LOOK.major, 0.55).mul(faint);
  let c = mix(U.plate, U.minor, minor);
  c = mix(c, U.major, major);
  // contact shade under the parts: the texture spans the plate rectangle, rendered from below (contact-shade.ts), so
  // +X is at u = 0 (mirrored) and +Y, the top of that image, at v = 0 (render targets read top row first in three,
  // on WebGPU and WebGL alike)
  const uv = vec2(U.centre.x.add(U.half.x).sub(p.x), U.centre.y.add(U.half.y).sub(p.y)).div(U.half.mul(2));
  const t = texture(shadeTexture, uv).r;
  const shade = t.mul(float(2).sub(t)).mul(U.shade); // eased: the soft edge reaches a little further out
  c = c.mul(float(1).sub(shade));
  c = mix(c, mix(U.edge, U.front, front), edge.mul(faint));
  m.colorNode = c;
  return m;
}

/** Point the plate shader at a new contact-shade texture (its target was resized). */
export function setPlateShadeTexture(t: THREE.Texture) {
  shadeTexture = t;
  if (material) { material.dispose(); material = undefined; }
}

export function setPlatePixelRatio(r: number) { U.dpr.value = r; }

/**
 * The plate mesh for a volume: a rectangle or a disc exactly the plate's size (its own outline is the geometry
 * edge, antialiased by MSAA, with the edge band just inside it), plus a small filled arrow off the front edge.
 */
export function buildPlate(C: SceneColors, v: { cx: number; cy: number; sx: number; sy: number; cylinder: boolean; known: boolean }, order: number): THREE.Object3D[] {
  U.centre.value.set(v.cx, v.cy);
  U.half.value.set(v.sx / 2, v.sy / 2);
  U.cylinder.value = v.cylinder ? 1 : 0;
  U.known.value = v.known ? 1 : 0;
  setCol(U.plate, C.plate); setCol(U.minor, C.gridMinor); setCol(U.major, C.gridMajor); setCol(U.edge, C.plateEdge); setCol(U.front, C.front);
  U.shade.value = C.contactShade;
  material ??= plateMaterial();
  const g = v.cylinder ? new THREE.CircleGeometry(v.sx / 2, 192) : new THREE.PlaneGeometry(v.sx, v.sy);
  const plate = new THREE.Mesh(g, material);
  plate.position.set(v.cx, v.cy, 0);
  plate.renderOrder = order;
  plate.userData.shared = true; // the material is shared by every plate: viewport.ts must not dispose it
  // the front marker: a small filled arrow just off the front edge, pointing out (towards the machine's door)
  const a = Math.min(v.sx, v.sy) * 0.028, gap = a * 0.5, fy = v.cy - v.sy / 2 - gap;
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([v.cx - a, fy, 0, v.cx, fy - a * 0.9, 0, v.cx + a, fy, 0], 3));
  const arrow = new THREE.Mesh(tri, new THREE.MeshBasicMaterial({ color: C.front, side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
  arrow.renderOrder = order + 1;
  return [plate, arrow];
}
