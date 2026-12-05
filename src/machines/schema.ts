import { z } from 'zod';
import type { MachineProfile } from '../core/model/types';

const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const nonNeg = z.number().min(0);

/** Machine profile schema. 0 means "unknown, not verified": never invent machine data. */
export const machineProfileSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  vendor: z.string().min(1),
  model: z.string().min(1),
  technology: z.enum(['polymer-pbf', 'metal-pbf', 'vpp', 'mex']),
  buildVolume: z.object({ x: nonNeg, y: nonNeg, z: nonNeg }),
  origin: z.enum(['center-bottom', 'corner-bottom']),
  keepOut: z.array(z.object({ min: vec3, max: vec3 })),
  defaults: z.object({ minSpacing: nonNeg, layerThickness: nonNeg }),
  materials: z.array(z.string()),
  outputs: z.array(z.string()),
  verified: z.boolean(),
  source: z.string().optional(),
}).strict().refine((m) => !m.verified || !!m.source, { message: 'A verified profile must name its datasheet source' });

export function parseMachineProfile(json: unknown): MachineProfile {
  return machineProfileSchema.parse(json) as MachineProfile;
}

/** True when a profile value is still unknown (0). */
export const hasUnknownVolume = (m: MachineProfile) => m.buildVolume.x <= 0 || m.buildVolume.y <= 0 || m.buildVolume.z <= 0;
