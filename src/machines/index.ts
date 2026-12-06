import { extentBox, extentRadius, type Extent } from '../geometry/extent';
import type { MachineProfile, TechnologyId, Vec3 } from '../core/model/types';
import { fmtLengths } from '../core/units';
import type { Box } from '../core/model/bounds';
import { parseMachineProfile } from './schema';

const files = import.meta.glob<{ default: unknown }>('./profiles/*.json', { eager: true });

const TECH_ORDER: TechnologyId[] = ['polymer-pbf', 'metal-pbf', 'vpp', 'mex'];
const byName = (a: MachineProfile, b: MachineProfile) =>
  TECH_ORDER.indexOf(a.technology) - TECH_ORDER.indexOf(b.technology) ||
  Number(b.vendor === 'Generic') - Number(a.vendor === 'Generic') ||
  a.vendor.localeCompare(b.vendor) || a.model.localeCompare(b.model, undefined, { numeric: true });

/** All machine profiles, validated at load. One JSON file per machine in profiles/; by technology, generic first, then vendor and model. */
export const MACHINES: MachineProfile[] = Object.values(files).map((f) => parseMachineProfile(f.default)).sort(byName);
/** Default for a new build: a machine whose build volume comes from the manufacturer's datasheet. */
export const DEFAULT_MACHINE_ID = 'eos-p396';

/** Machine a new build opens on: the one chosen in Settings while it still exists, else the default. */
export function startMachineId(preferred?: string | null): string {
  return preferred && MACHINES.some((m) => m.id === preferred) ? preferred : DEFAULT_MACHINE_ID;
}

/** The machine of a saved or opened build: its own if this app knows it, else the generic profile (volume unknown, never a guess). */
export const GENERIC_MACHINE_ID = 'generic-sls';
export function knownMachineId(id: string): string {
  return MACHINES.some((m) => m.id === id) ? id : GENERIC_MACHINE_ID;
}

export function getMachine(id: string): MachineProfile {
  const m = MACHINES.find((p) => p.id === id);
  if (!m) throw new Error(`Unknown machine ${id}`);
  return m;
}

export interface MachineGroup { technology: TechnologyId; vendor: string; machines: MachineProfile[] }

/** Technology, then vendor, in display order, each with its machines. */
export function machinesByVendor(): MachineGroup[] {
  const groups: MachineGroup[] = [];
  for (const m of MACHINES) {
    const g = groups.at(-1);
    if (g && g.vendor === m.vendor && g.technology === m.technology) g.machines.push(m);
    else groups.push({ technology: m.technology, vendor: m.vendor, machines: [m] });
  }
  return groups;
}

export interface EffectiveVolume {
  size: { x: number; y: number; z: number };
  shape: 'box' | 'cylinder';
  known: boolean;
  userEntered: boolean;
  /** Bounding box of the volume (for a cylinder: the box around it). */
  min: Vec3;
  max: Vec3;
  /** Rectangle on the plate to arrange parts in: the box itself, or the square inside a cylinder. */
  plate: Box;
}

/** Size of the build volume to draw and place into: profile value, else the user's entry, else unknown. */
export function effectiveVolume(m: MachineProfile, override?: { x: number; y: number; z: number }): EffectiveVolume {
  const p = m.buildVolume;
  const profileKnown = p.x > 0 && p.y > 0 && p.z > 0;
  const size = profileKnown ? p : override && override.x > 0 && override.y > 0 && override.z > 0 ? override : undefined;
  const s = size ?? { x: 0, y: 0, z: 0 };
  const shape = profileKnown ? m.buildVolumeShape ?? 'box' : 'box'; // a user entry is a box
  const min: Vec3 = m.origin === 'center-bottom' ? [-s.x / 2, -s.y / 2, 0] : [0, 0, 0];
  const max: Vec3 = [min[0] + s.x, min[1] + s.y, s.z];
  let plate: Box = { min, max };
  if (shape === 'cylinder') {
    const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, h = s.x / 2 / Math.SQRT2;
    plate = { min: [cx - h, cy - h, 0], max: [cx + h, cy + h, s.z] };
  }
  return { size: s, shape, known: !!size, userEntered: !profileKnown && !!size, min, max, plate };
}

/**
 * How far (mm) geometry may pass a wall before it counts as outside. One value for the check and for the part
 * shader, so a copy flagged outside always shows where, and a copy resting on the plate or against a wall is in.
 */
export const VOLUME_TOL = 0.01;

/**
 * True when some vertex of a copy leaves the volume: exact, from the copy's extent (geometry/extent.ts) and
 * translation. Box: the X/Y/Z ranges; cylinder: the outline's furthest point from the axis.
 */
export function extentOutside(e: Extent, t: ArrayLike<number>, v: EffectiveVolume, tol = VOLUME_TOL): boolean {
  const b = extentBox(e, t);
  if (b.min.some((x, k) => x < v.min[k] - tol) || b.max.some((x, k) => x > v.max[k] + tol)) return true;
  if (v.shape !== 'cylinder') return false;
  return extentRadius(e, t, (v.min[0] + v.max[0]) / 2, (v.min[1] + v.max[1]) / 2) > v.size.x / 2 + tol;
}

/** True when a box is not fully inside the volume (cylinder: every XY corner within the radius). For a copy's
 *  turned box corners this is only a bound: false means inside for sure, true means "check the geometry". */
export function outsideVolume(b: Box, v: EffectiveVolume, tol = VOLUME_TOL): boolean {
  if (b.min.some((x, k) => x < v.min[k] - tol) || b.max.some((x, k) => x > v.max[k] + tol)) return true;
  if (v.shape !== 'cylinder') return false;
  const cx = (v.min[0] + v.max[0]) / 2, cy = (v.min[1] + v.max[1]) / 2, r = v.size.x / 2 + tol;
  const dx = Math.max(Math.abs(b.min[0] - cx), Math.abs(b.max[0] - cx));
  const dy = Math.max(Math.abs(b.min[1] - cy), Math.abs(b.max[1] - cy));
  return dx * dx + dy * dy > r * r;
}

/**
 * Keep-out zones the box touches (profile `keepOut`, machine coordinates like the build volume).
 * Keep-out applies to every technology, so the check lives here, not in a technology module.
 */
export function keepOutHits(b: Box, m: MachineProfile, tol = 1e-3): Box[] {
  return m.keepOut.filter((k) => b.min.every((x, i) => x < k.max[i] - tol) && b.max.every((x, i) => x > k.min[i] + tol));
}

export const machineName = (m: MachineProfile) => (m.vendor === 'Generic' ? `Generic ${m.model}` : `${m.vendor} ${m.model}`);
export const volumeLabel = (v: { x: number; y: number; z: number }, shape: 'box' | 'cylinder' = 'box') =>
  shape === 'cylinder' ? `Ø${fmtLengths([v.x, v.z])}` : fmtLengths([v.x, v.y, v.z]);
