import type { Command, Id, Issue } from '../../model/types';
import { edit } from '../../model/build';
import { scene } from '../../model/store';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { geometryWorker, meshes, addWorkerMesh } from '../../../geometry/client';
import { setInspection, issuesStore } from '../../issues/store';
import { previewHost, setPreviewItems, setPreviewMessage, type MeshSwap } from '../preview';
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
  // the selected parts that have something to repair, else every part that has (the palette); a clean selection
  // would preview nothing
  defaultParams: (ctx) => ({ partIds: repairTargets(ctx.selection.map((i) => ctx.build.instances[i]?.partId).filter(Boolean) as Id[], issuesStore.getState().issues) }),
  async preview(ctx, { partIds }) {
    const swaps = new Map<Id, MeshSwap>();
    const reports: RepairReport[] = [];
    const items: { id: Id; name: string; change: string; copies: Id[] }[] = [];
    for (const pid of partIds) {
      const part = ctx.build.parts[pid];
      if (!part) continue;
      const r = await repaired(part.meshId);
      if (!r) continue;
      reports.push(r.report);
      const steps = repairSteps([r.report]);
      items.push({ id: pid, name: part.name, change: steps.length ? steps.join(', ') : 'nothing to repair', copies: Object.values(ctx.build.instances).filter((i) => i.partId === pid).map((i) => i.id) });
      // green = every triangle the repair adds or turns (removed ones are gone, so nothing to mark)
      if (r.report.addedTriangles + r.report.flipped + r.report.removedDegenerate + r.report.removedDuplicate > 0) swaps.set(pid, { meshId: r.meshId, highlight: changedTriangles(r.report) });
    }
    const names = partIds.map((id) => ctx.build.parts[id]?.name).filter(Boolean) as string[];
    setPreviewMessage(repairMessage(names, reports));
    // several parts: the bar lists each with its own change, and unticking one leaves it as it is
    if (items.length > 1 || scene.getState().preview?.items) setPreviewItems(items, (on) => ({ partIds: on.map((i) => i.id) }));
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

/** Triangles of the repaired mesh that the preview marks: added (hole fills) and turned outward. */
export function changedTriangles(r: Pick<RepairReport, 'added' | 'turned'>): Uint32Array {
  if (!r.turned?.length) return r.added;
  if (!r.added.length) return r.turned;
  const out = new Uint32Array(r.added.length + r.turned.length);
  out.set(r.turned); out.set(r.added, r.turned.length);
  return out;
}

/** Parts a repair should act on: the given ones that have something to repair, else every part that has. */
export function repairTargets(partIds: Id[], issues: readonly Pick<Issue, 'fixCommandId' | 'partId'>[]): Id[] {
  const fixable = [...new Set(issues.filter((i) => i.fixCommandId === 'parts.repair' && i.partId).map((i) => i.partId!))];
  const asked = [...new Set(partIds)];
  const hit = asked.filter((id) => fixable.includes(id));
  return hit.length ? hit : fixable.length ? fixable : asked;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What the repair preview shows, in words: what changes, and "green" only when something green is on screen
 * (hole fills and turned triangles; removed triangles leave nothing to mark).
 */
type ReportSums = Pick<RepairReport, 'holesFilled' | 'addedTriangles' | 'flipped' | 'removedDegenerate' | 'removedDuplicate'>;

/** What a repair does, summed over the reports, as short clauses ("closes 2 holes", "turns 14 inside-out triangles outward"). */
export function repairSteps(reports: ReportSums[]): string[] {
  const sum = (k: keyof ReportSums) => reports.reduce((n, r) => n + r[k], 0);
  const holes = sum('holesFilled'), flipped = sum('flipped'), empty = sum('removedDegenerate'), dup = sum('removedDuplicate');
  const steps: string[] = [];
  if (holes) steps.push(`closes ${count(holes, 'hole')}`);
  if (flipped) steps.push(`turns ${count(flipped, 'inside-out triangle')} outward`);
  if (empty) steps.push(`removes ${count(empty, 'empty triangle')}`);
  if (dup) steps.push(`removes ${count(dup, 'duplicate triangle')}`);
  return steps;
}

export function repairMessage(names: string[], reports: ReportSums[]): string {
  const what = names.length === 1 ? names[0] : names.length ? count(names.length, 'part') : 'The build';
  const sum = (k: keyof ReportSums) => reports.reduce((n, r) => n + r[k], 0);
  const holes = sum('holesFilled'), flipped = sum('flipped');
  const steps = repairSteps(reports);
  if (!steps.length) return `${what}: nothing to repair.`;
  const green = holes && flipped ? 'Green shows the new and turned triangles.' : holes ? 'Green shows what is added.' : flipped ? 'Green shows the turned triangles.' : '';
  return `Repair ${what}: ${steps.join(', ')}.${green ? ` ${green}` : ''}`;
}
