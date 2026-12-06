/**
 * parts.scale: scales a part's geometry (every copy) by plain percentages, e.g. shrinkage compensation. A file in the
 * wrong units is fixed with parts.setUnits (File units on the part card). Creates a new mesh id; undo restores the old one.
 */
import type { AnalysisSummary, Command, Id } from '../../model/types';
import { edit } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { previewHost, setPreviewMessage, type MeshSwap } from '../preview';
import { meshes } from '../../../geometry/client';
import { whatParts } from '../../model/diff';
import { worldBounds, type Box } from '../../model/bounds';
import { effectiveVolume } from '../../../machines';
import { scaleLabels } from '../../model/label-follow';

export interface ScaleParams { partIds: Id[]; factors: [number, number, number] }
type Scaled = { meshId: Id; analysis?: AnalysisSummary };
type Scaler = (meshId: Id, f: [number, number, number]) => Promise<Scaled | undefined>;

let scaler: Scaler = async (meshId, f) => {
  const { geometryWorker, addWorkerMesh, ensureInWorker, levelsPending } = await import('../../../geometry/client');
  const { setInspection, getInspection, issuesStore } = await import('../../issues/store');
  const { scaledInspection } = await import('../../issues/scaled');
  const { scene } = await import('../../model/store');
  await ensureInWorker([meshId]);
  // A scaled mesh keeps its source's triangles: reuse its detail levels and inspection when both are known (an import
  // read as inches has none yet, and a part still getting its full levels would keep the quick one). The summary is
  // scaled when the part has one; a part without one (?bench's big part) still takes this path.
  const src = meshes.buffers(meshId), inspection = getInspection(meshId);
  const analysis = Object.values(scene.getState().build.parts).find((p) => p.meshId === meshId)?.analysis;
  if (src && inspection && !levelsPending(meshId)) {
    const r = await geometryWorker().scaleOnly(meshId, f);
    if (!r) return undefined;
    addWorkerMesh({ meshId: r.meshId, positions: r.positions, lods: src.lods, bounds: r.bounds });
    setInspection(scaledInspection(inspection, r.meshId, f, issuesStore.getState().minWall));
    return { meshId: r.meshId, analysis: analysis && { ...analysis, volume: analysis.volume * f[0] * f[1] * f[2] } };
  }
  const r = await geometryWorker().scale(meshId, f);
  if (!r) return undefined;
  addWorkerMesh(r.part);
  setInspection(r.inspection);
  return { meshId: r.part.meshId, analysis: r.part.analysis };
};
/** A scaled copy of a mesh (new id), shared with the preview cache. Import uses it for files read as inches. */
export const scaleMesh = (meshId: Id, f: [number, number, number]) => scaled(meshId, f);
/** Tests: scale without a worker. */
export const setScaler = (s: Scaler) => { scaler = s; cache.clear(); };

/** Results computed for a preview are reused by apply (keyed by source mesh and factors). */
const cache = new Map<string, Promise<Scaled | undefined>>();
// results may name released meshes; released only when no preview or command runs, so start over
meshes.onRelease(() => cache.clear());
const scaled = (meshId: Id, f: [number, number, number]) => {
  const key = `${meshId}|${f.join(',')}`;
  let p = cache.get(key);
  if (!p) { p = scaler(meshId, f); cache.set(key, p); }
  return p;
};

/** One limit for the Scale part fields and the command: 1 % to 10 000 % per axis. */
export const SCALE_PCT = { min: 1, max: 10000 } as const;
const valid = (f: number[]) => f.length === 3 && f.every((v) => Number.isFinite(v) && v >= SCALE_PCT.min / 100 - 1e-9 && v <= SCALE_PCT.max / 100 + 1e-9);

export const scaleParts: Command<ScaleParams> = registerCommand<ScaleParams>({
  id: 'parts.scale',
  palette: 'panel',
  label: 'Scale part',
  announce: true,
  describe: ({ partIds, factors }, before) => `Scale ${whatParts(before, partIds)} to ${[...new Set(factors.map((f) => +(f * 100).toFixed(2)))].join(' × ')} %`,
  stages: ['inspect', 'place'],
  isAvailable: (ctx) => ctx.selection.some((i) => ctx.build.instances[i]),
  defaultParams: (ctx) => ({ partIds: [...new Set(ctx.selection.map((i) => ctx.build.instances[i]?.partId).filter(Boolean))] as Id[], factors: [1, 1, 1] }),
  async preview(ctx, { partIds, factors }) {
    if (!valid(factors)) throw new Error(`Use ${SCALE_PCT.min} % to ${SCALE_PCT.max.toLocaleString('en')} % per axis`);
    const swaps = new Map<Id, MeshSwap>();
    for (const pid of partIds) {
      const part = ctx.build.parts[pid];
      const r = part && (await scaled(part.meshId, factors));
      if (r) swaps.set(pid, { meshId: r.meshId });
    }
    const pct = factors.map((v) => `${+(v * 100).toFixed(2)}%`);
    const crowd = crowding(ctx, swaps);
    setPreviewMessage(`Previewing ${partIds.length === 1 ? ctx.build.parts[partIds[0]]?.name ?? 'the part' : `${partIds.length} parts`} at ${new Set(pct).size === 1 ? pct[0] : pct.join(' × ')}. Every copy changes.`
      + (crowd ? ` ${crowd} ${crowd === 1 ? 'copy' : 'copies'} would then touch others or leave the volume: Auto-nest after Apply.` : ''));
    return { dispose: previewHost().swapMeshes(swaps) };
  },
  async apply(ctx, { partIds, factors }) {
    if (!valid(factors)) throw new Error(`Use ${SCALE_PCT.min} % to ${SCALE_PCT.max.toLocaleString('en')} % per axis`);
    if (factors.every((v) => v === 1)) return [];
    const out: [Id, Scaled][] = [];
    for (const pid of partIds) {
      const part = ctx.build.parts[pid];
      if (!part) continue;
      const r = await abortable(scaled(part.meshId, factors), ctx.signal);
      if (ctx.signal.aborted) return [];
      if (r) out.push([pid, r]);
    }
    return edit(ctx.build, (d) => {
      for (const [pid, r] of out) {
        d.parts[pid].meshId = r.meshId;
        if (r.analysis) d.parts[pid].analysis = r.analysis;
        scaleLabels(d, pid, factors); // labels sit in part coordinates: they move with the surface
      }
    });
  },
});

/**
 * How many copies newly touch another copy's box or leave the build volume once the parts in `swaps` take their new
 * meshes (boxes, so "may touch"; the placement check decides after Apply). Copies already crowded before are not counted.
 */
function crowding(ctx: Parameters<typeof scaleParts.isAvailable>[0], swaps: Map<Id, { meshId: Id }>): number {
  const all = Object.values(ctx.build.instances);
  const box = (meshId: Id | undefined, t: ArrayLike<number>) => { const info = meshId ? ctx.geometry.info(meshId) : undefined; return info ? worldBounds(info.bounds, t) : undefined; };
  const before = all.map((i) => box(ctx.build.parts[i.partId]?.meshId, i.transform));
  const after = all.map((i, k) => (swaps.has(i.partId) ? box(swaps.get(i.partId)!.meshId, i.transform) : before[k]));
  const v = effectiveVolume(ctx.machine, ctx.build.machineOverrides.buildVolume);
  const vol: Box | undefined = v.known ? { min: v.min, max: v.max } : undefined;
  const touch = (a: Box, b: Box) => [0, 1, 2].every((k) => a.min[k] < b.max[k] - 1e-3 && b.min[k] < a.max[k] - 1e-3);
  const out = (b: Box) => !!vol && [0, 1, 2].some((k) => b.min[k] < vol.min[k] - 1e-3 || b.max[k] > vol.max[k] + 1e-3);
  const crowded = (boxes: (Box | undefined)[], k: number) => { const b = boxes[k]; return !!b && (out(b) || boxes.some((o, j) => j !== k && !!o && touch(b, o))); };
  let n = 0;
  all.forEach((i, k) => { if (swaps.has(i.partId) && crowded(after, k) && !crowded(before, k)) n++; });
  return n;
}
