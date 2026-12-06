/**
 * Changing the machine is an explicit action, so its consequence is shown at once (journey review W8): the view frames
 * the new plate and the build, and when copies no longer fit, a toast says how many with Auto-nest and Undo.
 */
import { run, scene } from '../core/model/store';
import { startPreview } from '../core/commands/preview';
import { effectiveVolume, machineName, outsideVolume } from '../machines';
import { instanceBounds } from '../core/model/bounds';
import { meshes } from '../geometry/client';
import { activeInteraction, activeViewport } from './ViewportHost';

export async function changeMachine(machineId: string) {
  if (!(await run('machine.select', { machineId }))) return;
  const s = scene.getState();
  if (activeViewport && activeInteraction) activeViewport.framePlate(activeInteraction.allBox());
  const v = effectiveVolume(s.machine, s.build.machineOverrides.buildVolume);
  if (!v.known) return;
  const out = Object.values(s.build.instances).filter((i) => {
    const p = s.build.parts[i.partId];
    const b = p && instanceBounds(meshes.info(p.meshId), i.transform);
    return !!b && outsideVolume(b, v);
  }).length;
  if (!out) return;
  // the change's own result: Undo takes the machine change back (its history entry is the newest)
  const entry = s.historyLabels.filter((l) => !l.undone).length;
  scene.setState({ result: { id: Date.now(), text: `${out} ${out === 1 ? 'copy' : 'copies'} outside ${machineName(s.machine)}`, entry, instances: [],
    action: { label: 'Auto-nest', run: () => void startPreview('build.autoNest', {}) } } });
}
