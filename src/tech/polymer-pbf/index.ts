/**
 * Polymer powder bed fusion (SLS, MJF): parts fill the 3D volume, no supports.
 * Machine numbers come from the profile; nothing here invents them.
 */
import type { Issue, TechnologyModule } from '../../core/model/types';
import { instanceBounds, unionBox } from '../../core/model/bounds';
import { effectiveVolume, outsideVolume } from '../../machines';

export const polymerPbf: TechnologyModule = {
  id: 'polymer-pbf',
  label: 'Polymer powder bed fusion',
  stages: ['machine', 'import', 'inspect', 'place', 'validate', 'export'],
  placement: { mode: 'volume-3d', autoPlaceCommandId: 'instances.arrange' },
  validators: [
    // every instance inside the build volume (needs a known volume)
    (build, machine, ctx) => {
      const v = effectiveVolume(machine, build.machineOverrides.buildVolume);
      if (!v.known) return [];
      const out: Issue[] = [];
      for (const i of Object.values(build.instances)) {
        const part = build.parts[i.partId];
        const b = part && instanceBounds(ctx.info(part.meshId), i.transform);
        if (!b || !outsideVolume(b, v)) continue;
        out.push({ id: `${i.id}:volume`, severity: 'error', kind: 'out-of-volume', instanceId: i.id, partId: i.partId,
          location: { point: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2] },
          message: 'Sticks out of the build volume. Move it inside or use Arrange on plate.', fixCommandId: 'instances.arrange' });
      }
      return out;
    },
  ],
  metrics(build, machine, ctx) {
    const boxes = Object.values(build.instances).map((i) => instanceBounds(ctx.info(build.parts[i.partId]?.meshId), i.transform)).filter((b) => !!b);
    const u = unionBox(boxes);
    const height = u ? Math.max(0, u.max[2]) : 0;
    const v = effectiveVolume(machine, build.machineOverrides.buildVolume);
    const partVolume = Object.values(build.instances).reduce((s, i) => s + (build.parts[i.partId]?.analysis?.volume ?? 0), 0);
    const metrics = [
      { id: 'instances', label: 'Parts', value: boxes.length, unit: '' },
      { id: 'height', label: 'Build height', value: height, unit: 'mm', digits: 0 },
    ];
    const plateArea = v.shape === 'cylinder' ? Math.PI * (v.size.x / 2) ** 2 : v.size.x * v.size.y;
    if (v.known && height > 0) metrics.push({ id: 'density', label: 'Packing density', value: (100 * partVolume) / (plateArea * height), unit: '%', digits: 1 });
    return metrics;
  },
};
