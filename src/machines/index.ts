import type { MachineProfile, Vec3 } from '../core/model/types';
import { parseMachineProfile } from './schema';
import genericSls from './profiles/generic-sls.json';
import eosP396 from './profiles/eos-p396.json';

/** All machine profiles, validated at load. One JSON file per machine in profiles/. */
export const MACHINES: MachineProfile[] = [genericSls, eosP396].map(parseMachineProfile);
export const DEFAULT_MACHINE_ID = 'generic-sls';

export function getMachine(id: string): MachineProfile {
  const m = MACHINES.find((p) => p.id === id);
  if (!m) throw new Error(`Unknown machine ${id}`);
  return m;
}

export interface EffectiveVolume { size: { x: number; y: number; z: number }; known: boolean; userEntered: boolean; min: Vec3; max: Vec3 }

/** Size of the build volume to draw and place into: profile value, else the user's entry, else unknown. */
export function effectiveVolume(m: MachineProfile, override?: { x: number; y: number; z: number }): EffectiveVolume {
  const p = m.buildVolume;
  const profileKnown = p.x > 0 && p.y > 0 && p.z > 0;
  const size = profileKnown ? p : override && override.x > 0 && override.y > 0 && override.z > 0 ? override : undefined;
  const s = size ?? { x: 0, y: 0, z: 0 };
  const min: Vec3 = m.origin === 'center-bottom' ? [-s.x / 2, -s.y / 2, 0] : [0, 0, 0];
  const max: Vec3 = [min[0] + s.x, min[1] + s.y, s.z];
  return { size: s, known: !!size, userEntered: !profileKnown && !!size, min, max };
}
