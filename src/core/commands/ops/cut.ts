/**
 * parts.cut: splits a part with an axis-aligned plane (in the part's own coordinates) into two
 * new parts. Every copy of the part becomes one copy of each piece, in the same place. The
 * preview shows both pieces, the far side highlighted. Undo restores the original part.
 */
import { fmtLength } from '../../units';
import type { AnalysisSummary, Command, Id } from '../../model/types';
import { edit, newId } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { previewHost, setPreviewMessage } from '../preview';
import { meshes } from '../../../geometry/client';
import { whatParts } from '../../model/diff';

export type CutAxis = 'x' | 'y' | 'z';
export type CutKeep = 'both' | 'below' | 'above';
/** `keep`: both pieces (default), or only the one below / above the plane (the other is dropped). */
export interface CutParams { partId: Id; axis: CutAxis; offset: number; keep?: CutKeep }
export interface CutResult { pieces: { side: 'above' | 'below'; meshId: Id; analysis?: AnalysisSummary }[]; preview?: { meshId: Id; highlight: Uint32Array } }
type Cutter = (meshId: Id, axis: CutAxis, offset: number) => Promise<CutResult | undefined>;

let cutter: Cutter = async (meshId, axis, offset) => {
  const { geometryWorker, meshes, ensureInWorker } = await import('../../../geometry/client');
  const { setInspection } = await import('../../issues/store');
  await ensureInWorker([meshId]);
  const r = await geometryWorker().cut(meshId, axis, offset);
  if (!r) return undefined;
  for (const p of [...r.pieces, r.preview]) meshes.add(p.part.meshId, p.part.positions, p.part.lods, p.part.bounds);
  for (const p of r.pieces) setInspection(p.inspection);
  return { pieces: r.pieces.map((p) => ({ side: p.side, meshId: p.part.meshId, analysis: p.part.analysis })), preview: { meshId: r.preview.part.meshId, highlight: r.preview.highlight } };
};
/** Tests: cut without a worker. */
export const setCutter = (c: Cutter) => { cutter = c; cache.clear(); };

const cache = new Map<string, Promise<CutResult | undefined>>();
// results may name released meshes; released only when no preview or command runs, so start over
meshes.onRelease(() => cache.clear());
const cutOf = (meshId: Id, axis: CutAxis, offset: number) => {
  const key = `${meshId}|${axis}|${offset}`;
  let p = cache.get(key);
  if (!p) { p = cutter(meshId, axis, offset); cache.set(key, p); p.catch(() => cache.delete(key)); }
  return p;
};

/** The two pieces of a cut (cached: the preview, the panel and Apply share one cut). */
export const cutPieces = (meshId: Id, axis: CutAxis, offset: number) => cutOf(meshId, axis, offset);

export const SIDE: Record<CutAxis, Record<'above' | 'below', string>> = {
  x: { below: 'left', above: 'right' }, y: { below: 'front', above: 'back' }, z: { below: 'bottom', above: 'top' },
};

export const cutPart: Command<CutParams> = registerCommand<CutParams>({
  id: 'parts.cut',
  palette: 'panel',
  label: 'Cut part',
  announce: true,
  describe: ({ partId, axis, offset, keep = 'both' }, before) => `Cut ${whatParts(before, [partId])} at ${String(axis).toUpperCase()} ${fmtLength(offset, 2)}${keep === 'both' ? '' : `, keep ${SIDE[axis][keep]}`}`,
  stages: ['inspect', 'place'],
  isAvailable: (ctx) => ctx.selection.some((i) => ctx.build.instances[i]),
  async preview(ctx, { partId, axis, offset, keep = 'both' }) {
    const part = ctx.build.parts[partId];
    if (!part) throw new Error('Select a part to cut');
    const r = await cutOf(part.meshId, axis, offset);
    if (!r?.preview || r.pieces.length < 2) throw new Error('The plane does not cross the part');
    if (keep !== 'both') {
      const kept = r.pieces.find((p) => p.side === keep)!;
      setPreviewMessage(`Keeps the ${SIDE[axis][keep]} of ${part.name}; every copy is cut.`);
      return { dispose: previewHost().swapMeshes(new Map([[partId, { meshId: kept.meshId }]])) };
    }
    setPreviewMessage(`Cutting ${part.name} at ${axis.toUpperCase()} = ${fmtLength(offset, 2)} into ${SIDE[axis].below} and ${SIDE[axis].above} (highlighted). Every copy is cut.`);
    return { dispose: previewHost().swapMeshes(new Map([[partId, { meshId: r.preview.meshId, highlight: r.preview.highlight }]])) };
  },
  async apply(ctx, { partId, axis, offset, keep = 'both' }) {
    const part = ctx.build.parts[partId];
    if (!part) throw new Error('Select a part to cut');
    const r = await abortable(cutOf(part.meshId, axis, offset), ctx.signal);
    if (ctx.signal.aborted || !r) return [];
    if (r.pieces.length < 2) throw new Error('The plane does not cross the part');
    const copies = Object.values(ctx.build.instances).filter((i) => i.partId === partId);
    return edit(ctx.build, (d) => {
      for (const piece of r.pieces.filter((p) => keep === 'both' || p.side === keep)) {
        const pid = newId('part');
        d.parts[pid] = { ...structuredClone({ ...part, analysis: undefined }), id: pid, name: keep === 'both' ? `${part.name} (${SIDE[axis][piece.side]})` : part.name, meshId: piece.meshId, analysis: piece.analysis, quantity: copies.length };
        for (const c of copies) {
          const iid = newId('inst');
          d.instances[iid] = { id: iid, partId: pid, transform: new Float32Array(c.transform), locked: c.locked };
        }
      }
      for (const c of copies) delete d.instances[c.id];
      delete d.parts[partId];
    });
  },
  selectAfter: (_c, _p, patches) => patches.filter((p) => p.path[0] === 'instances' && p.op === 'add').map((p) => String(p.path[1])),
});
