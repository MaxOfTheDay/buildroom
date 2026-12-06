/**
 * Polymer powder bed fusion (SLS, MJF): parts fill the 3D volume, no supports.
 * Machine numbers come from the profile; nothing here invents them.
 */
import type { BuildMetric, Issue, TechnologyModule } from '../../core/model/types';
import { instanceBounds, unionBox } from '../../core/model/bounds';
import { effectiveVolume, extentOutside, outsideVolume } from '../../machines';
import { extentBox } from '../../geometry/extent';
import { linearDet } from '../../core/model/mat4';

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
        out.push({ id: `${i.id}:volume`, severity: 'error', kind: 'out-of-volume', instanceId: i.id, partId: i.partId,
          location: { point: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2] },
          message: 'Sticks out of the build volume. Move it inside or run auto-nest.', fixCommandId: 'build.autoNest' });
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
