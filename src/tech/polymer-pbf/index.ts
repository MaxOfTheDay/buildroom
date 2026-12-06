/**
 * Polymer powder bed fusion (SLS, MJF): parts fill the 3D volume, no supports.
 * Machine numbers come from the profile; nothing here invents them.
 */
import type { BuildMetric, Issue, TechnologyModule } from '../../core/model/types';
import { instanceBounds, unionBox } from '../../core/model/bounds';
import { effectiveVolume, extentOutside, outsideVolume } from '../../machines';
import { extentBox } from '../../geometry/extent';
import { linearDet } from '../../core/model/mat4';
import { fmtLength } from '../../core/units';

export const polymerPbf: TechnologyModule = {
  id: 'polymer-pbf',
  label: 'Polymer powder bed fusion',
  stages: ['machine', 'inspect', 'place', 'validate', 'export'],
  placement: { mode: 'volume-3d', autoPlaceCommandId: 'build.autoNest', checkSpacing: true, spacingReason: 'Parts this close can fuse.' },
  validators: [
    // every copy inside the build volume (needs a known volume). The turned box corners only bound a copy: inside
    // them it is inside for sure; otherwise its exact extent decides (the same answer the part shader draws), and
    // while that is measured the copy is left out rather than guessed
    (build, machine, ctx) => {
      const v = effectiveVolume(machine, build.machineOverrides.buildVolume);
      if (!v.known) return [];
      const out: Issue[] = [];
      for (const i of Object.values(build.instances)) {
        const part = build.parts[i.partId];
        const corners = part && instanceBounds(ctx.info(part.meshId), i.transform);
        if (!corners || !outsideVolume(corners, v)) continue;
        let b = corners;
        if (ctx.extent) {
          const e = ctx.extent(part.meshId, i.transform);
          if (!e || !extentOutside(e, i.transform, v)) continue;
          b = extentBox(e, i.transform);
        }
        // only under the plate (a typed rotation, a scale): putting it back down is the fix, not a new layout
        const below = belowOnly(b, v);
        out.push({ id: `${i.id}:volume`, severity: 'error', kind: 'out-of-volume', instanceId: i.id, partId: i.partId,
          location: { point: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2] },
          title: 'Outside build volume', detail: below ? `${fmtLength(v.min[2] - b.min[2])} below the plate` : overBy(b, v),
          hint: 'Every copy must sit fully inside the machine\'s build volume. Move it in, drop it to the plate, or use Auto-nest.', fixCommandId: below ? 'instances.dropToFloor' : 'build.autoNest' });
      }
      return out;
    },
  ],
  metrics(build, machine, ctx) {
    const boxes = Object.values(build.instances).map((i) => instanceBounds(ctx.info(build.parts[i.partId]?.meshId), i.transform)).filter((b) => !!b);
    const u = unionBox(boxes);
    const height = u ? Math.max(0, u.max[2]) : 0;
    const v = effectiveVolume(machine, build.machineOverrides.buildVolume);
    // a copy scaled on its own (Transform > Advanced) holds |det| times the part's volume
    const partVolume = Object.values(build.instances).reduce((s, i) => s + Math.abs(linearDet(i.transform)) * (build.parts[i.partId]?.analysis?.volume ?? 0), 0);
    const metrics: BuildMetric[] = [
      { id: 'instances', label: 'Copies', value: boxes.length, unit: '', detail: true }, // the parts column counts parts
      { id: 'height', label: 'Build height', value: height, unit: 'mm', digits: 0 },
    ];
    const plateArea = v.shape === 'cylinder' ? Math.PI * (v.size.x / 2) ** 2 : v.size.x * v.size.y;
    if (v.known && height > 0) metrics.push({ id: 'density', label: 'Packing density', value: (100 * partVolume) / (plateArea * height), unit: '%', digits: 1 });
    metrics.push({ id: 'volume', label: 'Part volume', value: partVolume / 1000, unit: 'cm³', digits: 0, detail: true });
    const cs = ctx.crossSection;
    if (cs && cs.areas.length) {
      const peak = cs.areas.reduce((m, a) => Math.max(m, a), 0);
      // sintered area per layer drives exposure time: the peak shows the slowest layers
      metrics.push(v.known
        ? { id: 'peak', label: 'Peak cross-section', value: (100 * peak) / plateArea, unit: '% of plate', digits: 1, detail: true }
        : { id: 'peak', label: 'Peak cross-section', value: peak / 100, unit: 'cm²', digits: 0, detail: true });
    }
    return metrics;
  },
};

/** How far a copy reaches past the volume's walls, for the issue detail ("12 mm over"); a cylinder counts its radius. */
/** True when a copy leaves the volume only through the plate: inside on X and Y, and short enough to fit once dropped. */
function belowOnly(b: { min: number[]; max: number[] }, v: { min: number[]; max: number[]; shape?: string }): boolean {
  if (v.shape === 'cylinder' || b.min[2] >= v.min[2] - 0.05) return false;
  return [0, 1].every((k) => b.min[k] >= v.min[k] - 0.01 && b.max[k] <= v.max[k] + 0.01) && b.max[2] - b.min[2] <= v.max[2] - v.min[2];
}

function overBy(b: { min: number[]; max: number[] }, v: { min: number[]; max: number[]; shape?: string; size: { x: number } }): string | undefined {
  let d = 0;
  for (let k = 0; k < 3; k++) d = Math.max(d, v.min[k] - b.min[k], b.max[k] - v.max[k]);
  if (v.shape === 'cylinder') {
    const cx = (v.min[0] + v.max[0]) / 2, cy = (v.min[1] + v.max[1]) / 2;
    const dx = Math.max(Math.abs(b.min[0] - cx), Math.abs(b.max[0] - cx)), dy = Math.max(Math.abs(b.min[1] - cy), Math.abs(b.max[1] - cy));
    d = Math.max(d, Math.hypot(dx, dy) - v.size.x / 2);
  }
  return d > 0.05 ? `${fmtLength(d)} over` : undefined;
}
