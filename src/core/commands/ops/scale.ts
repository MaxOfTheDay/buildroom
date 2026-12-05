/**
 * parts.scale: scales a part's geometry (every copy), e.g. shrinkage compensation or a unit fix
 * (inches/centimetres). Creates a new mesh id; undo restores the old one. Preview swaps the mesh.
 */
import type { AnalysisSummary, Command, Id } from '../../model/types';
import { edit } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { previewHost, setPreviewMessage, type MeshSwap } from '../preview';
import { meshes } from '../../../geometry/client';
import { whatParts } from '../../model/diff';

export interface ScaleParams { partIds: Id[]; factors: [number, number, number] }
type Scaled = { meshId: Id; analysis?: AnalysisSummary };
type Scaler = (meshId: Id, f: [number, number, number]) => Promise<Scaled | undefined>;

let scaler: Scaler = async (meshId, f) => {
  const { geometryWorker, meshes, ensureInWorker } = await import('../../../geometry/client');
  const { setInspection } = await import('../../issues/store');
  await ensureInWorker([meshId]);
  const r = await geometryWorker().scale(meshId, f);
  if (!r) return undefined;
  meshes.add(r.part.meshId, r.part.positions, r.part.lods, r.part.bounds);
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

const valid = (f: number[]) => f.length === 3 && f.every((v) => Number.isFinite(v) && v > 0.001 && v < 1000);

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
    if (!valid(factors)) throw new Error('Scale factors must be positive');
    const swaps = new Map<Id, MeshSwap>();
    for (const pid of partIds) {
      const part = ctx.build.parts[pid];
      const r = part && (await scaled(part.meshId, factors));
      if (r) swaps.set(pid, { meshId: r.meshId });
    }
    const pct = factors.map((v) => `${+(v * 100).toFixed(2)}%`);
    setPreviewMessage(`Previewing ${partIds.length === 1 ? ctx.build.parts[partIds[0]]?.name ?? 'the part' : `${partIds.length} parts`} at ${new Set(pct).size === 1 ? pct[0] : pct.join(' × ')}. Every copy changes.`);
    return { dispose: previewHost().swapMeshes(swaps) };
  },
  async apply(ctx, { partIds, factors }) {
    if (!valid(factors)) throw new Error('Scale factors must be positive');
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
        // a part scaled up from tiny sizes has had its units decided
        const p = d.parts[pid], f = factors[0], uniform = f === factors[1] && f === factors[2];
        if (p.unitsDetected === 'unknown' && uniform && p.unitsAssumed !== 'in' && (f === 25.4 || f === 10)) p.unitsDetected = f === 10 ? 'cm' : 'in';
        // read as inches, scaled back down: it was millimetres after all
        if (p.unitsDetected === 'unknown' && uniform && p.unitsAssumed === 'in' && Math.abs(f * 25.4 - 1) < 1e-4) p.unitsDetected = 'mm';
      }
    });
  },
});
