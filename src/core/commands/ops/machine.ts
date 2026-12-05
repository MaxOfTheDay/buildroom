import type { Command } from '../../model/types';
import { edit } from '../../model/build';
import { registerCommand } from '../registry';
import { getMachine } from '../../../machines';
import { getTechnology } from '../../../tech';

export const selectMachine: Command<{ machineId: string }> = registerCommand({
  id: 'machine.select',
  palette: 'hidden',
  label: 'Change machine',
  describe: (_p, _b, after) => { const m = getMachine(after.machineId); return `Machine: ${m.vendor} ${m.model}`; },
  stages: ['machine'],
  isAvailable: () => true,
  async apply(ctx, { machineId }) {
    if (machineId === ctx.build.machineId) return [];
    const m = getMachine(machineId);
    if (!getTechnology(m.technology)) throw new Error(`${m.vendor} ${m.model} needs a workflow Buildroom doesn't have yet`);
    return edit(ctx.build, (d) => {
      d.machineId = m.id;
      d.technology = m.technology;
      d.machineOverrides = {};
    });
  },
});

/** Sets the build volume for a profile whose volume is unknown (0). User-entered, never written to the profile. */
export const setBuildVolume: Command<{ x: number; y: number; z: number } | undefined> = registerCommand({
  id: 'machine.setBuildVolume',
  palette: 'panel',
  label: 'Set build volume',
  stages: ['machine'],
  isAvailable: (ctx) => ctx.machine.buildVolume.x <= 0 || ctx.machine.buildVolume.y <= 0 || ctx.machine.buildVolume.z <= 0,
  async apply(ctx, v) {
    if (v && !(v.x > 0 && v.y > 0 && v.z > 0)) throw new Error('Every dimension must be above 0 mm');
    return edit(ctx.build, (d) => {
      if (v) d.machineOverrides.buildVolume = { ...v }; else delete d.machineOverrides.buildVolume;
    });
  },
});
