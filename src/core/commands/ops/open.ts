import type { Build, Command } from '../../model/types';
import { edit } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { openProjectFile } from '../../../geometry/client';
import { fromManifest, type BuildSettings } from '../../../io/project';
import { MACHINES } from '../../../machines';
import { count } from '../../model/diff';

export interface OpenParams { file: File }
/** Settings saved with the last opened build, for the app to apply (they live outside the build). */
export let lastOpenedSettings: BuildSettings | undefined;
type Reader = typeof openProjectFile;
let reader: Reader = openProjectFile;
/** Tests: read without a worker. */
export const setProjectReader = (r: Reader) => { reader = r; };

/**
 * Replace the build with one saved in a project file (`io/project.ts`). One undoable step: undo brings the
 * previous build back (its meshes stay alive through the history's inverse patches).
 */
export const openBuild: Command<OpenParams> = registerCommand({
  id: 'build.open',
  palette: 'hidden', // the palette offers "Open build…", which opens the file dialog
  label: 'Open build',
  stages: ['machine', 'inspect', 'place', 'validate', 'export'],
  announce: true,
  describe: (_p, _before, after) => `Open ${after.name} (${count(Object.keys(after.instances).length, 'copy', 'copies')})`,
  isAvailable: () => true,
  async apply(ctx, { file }) {
    ctx.progress(0.05, `Reading ${file.name}`);
    const r = await abortable(reader(file), ctx.signal);
    if (!r) {
      if (ctx.signal.aborted) return [];
      throw new Error(`${file.name} is not a saved Buildroom build`);
    }
    const next: Build = fromManifest(r.manifest, r.meshIds);
    lastOpenedSettings = r.manifest.settings;
    for (const p of Object.values(next.parts)) {
      const k = r.manifest.build.parts.find((x) => x.id === p.id)!.mesh;
      p.analysis ??= r.analyses[k];
    }
    // a profile this version no longer has: keep the build, on the generic profile with its own volume entry
    if (!MACHINES.some((m) => m.id === next.machineId)) next.machineId = MACHINES.find((m) => m.id === 'generic-sls')?.id ?? ctx.build.machineId;
    return edit(ctx.build, (d) => {
      d.id = next.id; d.name = next.name; d.machineId = next.machineId; d.materialId = next.materialId; d.technology = next.technology;
      d.machineOverrides = next.machineOverrides; d.parts = next.parts; d.instances = next.instances; d.supports = next.supports;
    });
  },
  selectAfter: () => [],
});
