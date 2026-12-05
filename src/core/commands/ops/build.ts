import type { Command } from '../../model/types';
import { edit, emptyBuild } from '../../model/build';
import { registerCommand } from '../registry';
import { getMachine, startMachineId } from '../../../machines';
import { settings } from '../../settings';

/** Names the build (top bar). Used as the 3MF title and for export file names. */
export const renameBuild: Command<{ name: string }> = registerCommand({
  id: 'build.rename',
  palette: 'hidden',
  label: 'Rename build',
  describe: (_p, _b, after) => `Rename to ${after.name}`,
  stages: ['import', 'inspect', 'place', 'validate', 'export'],
  isAvailable: () => true,
  async apply(ctx, { name }) {
    const n = name.trim().slice(0, 80);
    if (!n || n === ctx.build.name) return [];
    return edit(ctx.build, (d) => { d.name = n; });
  },
});

/** Names a part (parts list, right-click menu, part card). The name is used in the 3MF and the job sheet. */
export const renamePart: Command<{ partId: string; name: string }> = registerCommand({
  id: 'parts.rename',
  palette: 'hidden',
  label: 'Rename part',
  describe: ({ name }) => `Rename part to ${name.trim()}`,
  stages: ['import', 'inspect', 'place', 'validate', 'export'],
  isAvailable: () => true,
  async apply(ctx, { partId, name }) {
    const n = name.trim().slice(0, 120);
    const part = ctx.build.parts[partId];
    if (!part || !n || n === part.name) return [];
    return edit(ctx.build, (d) => { d.parts[partId].name = n; });
  },
});

/** Start an empty build on the machine for new builds (Settings; top bar menu, palette). Undo brings the previous build back. */
export const newBuild: Command = registerCommand({
  id: 'build.new',
  label: 'New build',
  stages: ['machine', 'import', 'inspect', 'place', 'validate', 'export'],
  announce: true,
  isAvailable: (ctx) => Object.keys(ctx.build.parts).length > 0 || ctx.build.name !== emptyBuild(ctx.build.machineId, ctx.build.technology).name,
  async apply(ctx) {
    const machine = getMachine(startMachineId(settings.getState().defaultMachineId));
    const next = emptyBuild(machine.id, machine.technology);
    return edit(ctx.build, (d) => {
      d.id = next.id; d.name = next.name; d.parts = {}; d.instances = {}; d.supports = {};
      if (d.machineId !== machine.id) { d.machineId = machine.id; d.technology = machine.technology; d.machineOverrides = {}; }
    });
  },
  selectAfter: () => [],
});
