/**
 * A quieter transform gizmo. Three's TransformControls is loud by default: saturated primaries, arrows both
 * ways, side planes, a free-move centre and trackball rings, and fat invisible pickers that start a drag when the
 * press lands anywhere near the pivot (Max: "when an arrow is highlighted, it's not possible to rotate anymore
 * when starting from there"). This keeps only what a powder-bed user needs and makes every handle a deliberate
 * grab:
 * - move: one arrow per axis (positive direction) and the XY square (slide on the plate); no free-move centre,
 *   no YZ/XZ planes; pickers are thin rods that start away from the pivot, so a press on the part orbits;
 * - rotate: the three axis rings only (no view ring, no trackball), with thin pickers along the rings;
 * - colours: the viewport axis tokens, slightly see-through; the hovered or dragged handle turns the selection
 *   colour and opaque (TransformControls' own highlight, recoloured).
 */
import * as THREE from 'three/webgpu';
import type { TransformControls } from 'three/addons/controls/TransformControls.js';
import { VP } from './colors';

type Handle = THREE.Mesh & { name: string; tag?: string };
interface GizmoParts {
  gizmo: Record<'translate' | 'rotate' | 'scale', THREE.Object3D>;
  picker: Record<'translate' | 'rotate' | 'scale', THREE.Object3D>;
}

/** Handles' resting opacity: present but quiet; the hovered one is drawn opaque by TransformControls. */
export const GIZMO_REST_OPACITY = 0.7;
/** Picker rods: start this far from the pivot (in gizmo units, arrow tip at 0.6) and this thick. */
const ROD_START = 0.2, ROD_END = 0.62, ROD_RADIUS = 0.045, RING_TUBE = 0.035;

const AXES = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) } as const;

export function quietGizmo(tc: TransformControls) {
  tc.setColors(VP.axisX, VP.axisY, VP.axisZ, VP.selected);
  tc.setSize(0.75);
  const parts = (tc as unknown as { _gizmo: GizmoParts })._gizmo;

  // move: drop the free-move centre, side planes and negative arrows
  const dropTranslate = (h: Handle) => h.name === 'XYZ' || h.name === 'YZ' || h.name === 'XZ' || pointsBack(h);
  prune(parts.gizmo.translate, dropTranslate);
  prune(parts.picker.translate, dropTranslate);
  for (const h of handles(parts.picker.translate)) {
    if (h.name in AXES) h.geometry = rod(AXES[h.name as keyof typeof AXES]);
    else if (h.name === 'XY') h.geometry = new THREE.BoxGeometry(0.15, 0.15, 0.01).translate(0.15, 0.15, 0);
  }

  // rotate: axis rings only, thin pickers
  const dropRotate = (h: Handle) => h.name === 'E' || h.name === 'XYZE';
  prune(parts.gizmo.rotate, dropRotate);
  prune(parts.picker.rotate, dropRotate);
  for (const h of handles(parts.picker.rotate)) if (h.name in AXES) h.geometry = ring(h.name as keyof typeof AXES);

  // quiet at rest: TransformControls restores each material's first-seen opacity (_opacity) every frame
  for (const mode of ['translate', 'rotate'] as const) {
    for (const h of handles(parts.gizmo[mode])) {
      const m = h.material as THREE.Material & { _opacity?: number };
      if (h.tag === 'helper') continue;
      m.opacity = Math.min(m.opacity, GIZMO_REST_OPACITY);
      m._opacity = m.opacity;
    }
  }
}

function handles(root: THREE.Object3D): Handle[] { return root.children.slice() as Handle[]; }

function prune(root: THREE.Object3D, drop: (h: Handle) => boolean) {
  for (const h of handles(root)) if (drop(h)) { root.remove(h); h.geometry.dispose(); }
}

/** An arrow or its picker that sits on the negative side of its axis. */
function pointsBack(h: Handle): boolean {
  const axis = AXES[h.name as keyof typeof AXES];
  if (!axis) return false;
  h.geometry.computeBoundingBox();
  return h.geometry.boundingBox!.getCenter(new THREE.Vector3()).dot(axis) < -0.01;
}

/** A thin picker rod along `axis` from ROD_START to ROD_END (Cylinder is along Y; turn it onto the axis). */
function rod(axis: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(ROD_RADIUS, ROD_RADIUS, ROD_END - ROD_START, 6).translate(0, (ROD_START + ROD_END) / 2, 0);
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis));
}

/** A thin picker ring of the gizmo's radius (0.5) around `axis` (Torus lies in XY, around Z). */
function ring(name: keyof typeof AXES): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(0.5, RING_TUBE, 4, 48);
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), AXES[name]));
}
