/**
 * The section view's cut line: a thin line where a section plane crosses a part's surface, so it reads at a glance
 * which parts a cut touches and where (review https://claude.ai/artifact/2Sf1Z5EuXi4Hyb2oQ35gAd). Drawn by a twin of
 * each part mesh (`PartDraw.syncCutLines`) whose fragments are transparent except within a few pixels of a plane:
 * the twin shares the part's geometry and instance matrices, so it lands on the same pixels, front and back faces
 * alike (the far rim of a cut is a back face). One material for every part, colour mode and draw style; the
 * heatmap's vertex-pulled mesh gets the same twin over its own matrices.
 *
 * Ink, not the axis colour: blue already means selected (docs/design-system.md, viewport rules), and a blue rim made
 * cut parts look selected next to the real selection.
 */
import * as THREE from 'three/webgpu';
import { uniform, positionWorld, vec3, float, step, fwidth, smoothstep, abs, dot, max, mul } from 'three/tsl';
import type { SectionClip } from './parts';

/** Line width in screen pixels. */
export const CUT_LINE_PX = 1.5;
/** At most three planes ever clip at once (Cut away / Corner: one per axis; Slice: two). */
const MAX_PLANES = 3;
const planes = Array.from({ length: MAX_PLANES }, () => ({ n: uniform(new THREE.Vector3()), c: uniform(0), on: uniform(0) }));
const corner = uniform(0);
const ink = uniform(new THREE.Color());
let active = false;

/** Ink of the cut line per viewport scheme (setPartScheme). */
export function setCutLineColor(hex: string) { ink.value.set(hex); }

/** Follow the section's clip planes (undefined: no section, no line). Returns whether a line is drawn. */
export function setCutLinePlanes(clip: SectionClip | undefined): boolean {
  active = !!clip && clip.planes.length > 0;
  corner.value = clip?.intersect ? 1 : 0;
  planes.forEach((p, k) => {
    const src = active ? clip!.planes[k] : undefined;
    p.on.value = src ? 1 : 0;
    if (src) { p.n.value.copy(src.normal); p.c.value = src.constant; }
  });
  return active;
}
export const cutLineActive = () => active;

/**
 * 0…1 coverage of the line at this fragment. Plane k keeps n·p + c ≥ 0; the line is the kept side's last
 * CUT_LINE_PX pixels (fwidth of the distance). In Corner cut-away a plane only cuts where the other active planes
 * remove material too, so its line is limited to there; in Cut away and Slice the clipping hides the rest.
 */
function coverage() {
  const ds = planes.map((p) => dot(p.n, positionWorld).add(p.c));
  const bands = planes.map((p, k) => {
    const d = ds[k], w = fwidth(d);
    let b = float(1).sub(smoothstep(float(0), w.mul(CUT_LINE_PX), abs(d))).mul(step(1e-6, w)).mul(p.on);
    // corner: also where every other active plane removes (d < 0); an inactive plane does not limit
    const others = planes.map((q, j) => (j === k ? float(1) : float(1).sub(q.on.mul(step(0, ds[j])))));
    const limit = mul(mul(others[0], others[1]), others[2]);
    b = b.mul(float(1).sub(corner).add(corner.mul(limit)));
    return b;
  });
  return max(max(bands[0], bands[1]), bands[2]);
}

let material: THREE.MeshBasicNodeMaterial | undefined;
/** The twin's material: ink where a plane crosses the surface, transparent elsewhere. */
export function cutLineMaterial() {
  if (material) return material;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.colorNode = vec3(ink.r, ink.g, ink.b);
  m.opacityNode = coverage();
  return (material = m);
}
