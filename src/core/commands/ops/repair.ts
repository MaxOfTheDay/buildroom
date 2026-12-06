import type { Command, Id } from '../../model/types';
import { edit } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { geometryWorker, meshes, addWorkerMesh } from '../../../geometry/client';
import { setInspection } from '../../issues/store';
import { previewHost, type MeshSwap } from '../preview';
import type { RepairReport } from '../../../geometry/repair';
import { diffBuilds, partNames } from '../../model/diff';

export interface RepairParams { partIds: Id[] }

/** Repairs computed for a preview are reused by apply (keyed by the source mesh). */
const cache = new Map<Id, Promise<{ meshId: Id; report: RepairReport } | undefined>>();
// results may name released meshes; released only when no preview or command runs, so start over
meshes.onRelease(() => cache.clear());
export const lastRepairReports = new Map<Id, RepairReport>(); // partId -> report of the last apply

function repaired(meshId: Id) {
  let p = cache.get(meshId);
  if (!p) {
    p = geometryWorker().repair(meshId).then((r) => {
      if (!r) return undefined;
      addWorkerMesh(r.part);
      setInspection(r.inspection);
      return { meshId: r.part.meshId, report: r.report, analysis: r.part.analysis };
    });
    cache.set(meshId, p);
  }
  return p as Promise<{ meshId: Id; report: RepairReport; analysis?: import('../../model/types').AnalysisSummary } | undefined>;
}

export const repairParts: Command<RepairParams> = registerCommand<RepairParams>({
  id: 'parts.repair',
  palette: 'preview',
  label: 'Repair',
  announce: true,
  describe: (_p, before, after) => `Repair ${partNames(before, diffBuilds(before, after).partsChanged)}`,
  result: (_p, before, after) => `Repaired ${partNames(before, diffBuilds(before, after).partsChanged)}`,
  stages: ['inspect'],
  isAvailable: (ctx) => Object.keys(ctx.build.parts).length > 0,
  // selected parts, or every part when nothing is selected (the palette)
  defaultParams: (ctx) => {
    const sel = [...new Set(ctx.selection.map((i) => ctx.build.instances[i]?.partId).filter(Boolean))] as Id[];
    return { partIds: sel.length ? sel : Object.keys(ctx.build.parts) };
  },
  async preview(ctx, { partIds }) {
    const swaps = new Map<Id, MeshSwap>();
    for (const pid of partIds) {
      const part = ctx.build.parts[pid];
      if (!part) continue;
      const r = await repaired(part.meshId);
      if (r && r.report.addedTriangles + r.report.flipped + r.report.removedDegenerate + r.report.removedDuplicate > 0) swaps.set(pid, { meshId: r.meshId, highlight: r.report.added });
    }
    const undo = previewHost().swapMeshes(swaps);
    return { dispose: undo };
  },
  async apply(ctx, { partIds }) {
    const changes: [Id, Id, RepairReport, unknown][] = [];
    let done = 0;
    for (const pid of partIds) {
      const part = ctx.build.parts[pid];
      if (!part) continue;
      ctx.progress(done++ / partIds.length, `Repairing ${part.name}`);
      const r = await abortable(repaired(part.meshId), ctx.signal);
      if (ctx.signal.aborted) return [];
      if (!r) continue;
      const changed = r.report.addedTriangles + r.report.flipped + r.report.removedDegenerate + r.report.removedDuplicate > 0;
      lastRepairReports.set(pid, r.report);
      if (changed) changes.push([pid, r.meshId, r.report, r.analysis]);
    }
    return edit(ctx.build, (d) => {
      for (const [pid, meshId, , analysis] of changes) {
        d.parts[pid].meshId = meshId;
        if (analysis) d.parts[pid].analysis = analysis as typeof d.parts[string]['analysis'];
      }
    });
  },
});
