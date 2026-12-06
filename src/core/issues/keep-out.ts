/**
 * Copies inside a machine keep-out zone (profile `keepOut`): an error for every technology, since the
 * zone is the machine's, not the process's. Boxes are compared in machine coordinates, like the volume.
 */
import type { Build, Id, Issue, MachineProfile, MeshInfo } from '../model/types';
import { instanceBounds } from '../model/bounds';
import { extentBox, type Extent } from '../../geometry/extent';
import { keepOutHits } from '../../machines';
import { ISSUE_HINTS } from './copy';

export function keepOutIssues(build: Readonly<Build>, machine: MachineProfile, info: (meshId: Id) => MeshInfo | undefined, fixCommandId?: string, extent?: (meshId: Id, m: ArrayLike<number>) => Extent | undefined): Issue[] {
  if (!machine.keepOut.length) return [];
  const out: Issue[] = [];
  for (const i of Object.values(build.instances)) {
    const part = build.parts[i.partId];
    const corners = part && instanceBounds(info(part.meshId), i.transform);
    if (!corners || !keepOutHits(corners, machine).length) continue;
    // the turned box corners only bound a copy: its exact extent's box decides (left out while measured)
    const e = extent?.(part.meshId, i.transform);
    if (extent && !e) continue;
    const b = e ? extentBox(e, i.transform) : corners;
    if (!keepOutHits(b, machine).length) continue;
    out.push({ id: `${i.id}:keep-out`, severity: 'error', kind: 'keep-out', instanceId: i.id, partId: i.partId,
      location: { point: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2] },
      title: 'In keep-out zone', hint: ISSUE_HINTS['keep-out'], fixCommandId });
  }
  return out;
}
