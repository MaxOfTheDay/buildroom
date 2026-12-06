/**
 * parts.cut: splits a part with an axis-aligned plane (in the part's own coordinates) into two
 * new parts. Each piece is re-centred on its own bottom centre (like an import). Every copy of
 * the part becomes one copy of each piece: the lower piece stays where the copy was, the other
 * comes down to the copy's base and moves to a free spot beside it, so the pieces never sit on
 * each other. Keeping one side drops that piece to the copy's base. The preview shows the split
 * in place, the far side highlighted. Undo restores the original part.
 */
import { fmtLength } from '../../units';
import type { Box } from '../../model/bounds';
import { worldBounds } from '../../model/bounds';
import { multiply, translate } from '../../model/mat4';
import { placeOnPlate } from '../../model/arrange';
import { effectiveVolume } from '../../../machines';
import type { AnalysisSummary, Command, Id, Mat4, Vec3 } from '../../model/types';
import { edit, newId } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { previewHost, setPreviewMessage } from '../preview';
import { exactWorldBounds, meshes } from '../../../geometry/client';
import { whatParts } from '../../model/diff';
import { labelsForPiece } from '../../model/label-follow';

const AXIS = { x: 0, y: 1, z: 2 } as const;

export type CutAxis = 'x' | 'y' | 'z';
export type CutKeep = 'both' | 'below' | 'above';
/**
 * `axis`, `offset` and `keep` are in the part's own frame. `view` is how the panel showed it for the copy it opened on:
 * the build axis, whether the part axis runs the other way there, and the plane's distance from that copy's low side;
 * it only names things ("Knob (top)", "Cut Knob at Z 10 mm").
 */
export interface CutParams { partId: Id; axis: CutAxis; offset: number; keep?: CutKeep; view?: CutView }
export interface CutView { axis: CutAxis; flip: boolean; at: number }
/** `offset`: where the piece's re-centred origin sat in the cut part's frame. */
export interface CutResult { pieces: { side: 'above' | 'below'; meshId: Id; analysis?: AnalysisSummary; offset?: Vec3 }[]; preview?: { meshId: Id; highlight: Uint32Array } }
type Cutter = (meshId: Id, axis: CutAxis, offset: number) => Promise<CutResult | undefined>;

let cutter: Cutter = async (meshId, axis, offset) => {
  const { geometryWorker, addWorkerMesh, ensureInWorker } = await import('../../../geometry/client');
  const { setInspection } = await import('../../issues/store');
  await ensureInWorker([meshId]);
  const r = await geometryWorker().cut(meshId, axis, offset);
  if (!r) return undefined;
  for (const p of [...r.pieces, r.preview]) addWorkerMesh(p.part);
  for (const p of r.pieces) setInspection(p.inspection);
  return { pieces: r.pieces.map((p) => ({ side: p.side, meshId: p.part.meshId, analysis: p.part.analysis, offset: p.offset })), preview: { meshId: r.preview.part.meshId, highlight: r.preview.highlight } };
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
const other = (s: 'above' | 'below') => (s === 'above' ? 'below' : 'above');
/** The word for a piece (part-frame side) as the panel showed it: "top" is up on the copy the tool opened on. */
export const sideName = (p: Pick<CutParams, 'axis' | 'view'>, side: 'above' | 'below') => (p.view ? SIDE[p.view.axis][p.view.flip ? other(side) : side] : SIDE[p.axis][side]);
const where = (p: CutParams) => (p.view ? `${p.view.axis.toUpperCase()} ${fmtLength(p.view.at, 2)}` : `${p.axis.toUpperCase()} ${fmtLength(p.offset, 2)}`);
const plane = (p: CutParams) => (p.view ? `${fmtLength(p.view.at, 2)} from the ${SIDE[p.view.axis].below} along ${p.view.axis.toUpperCase()}` : `${p.axis.toUpperCase()} = ${fmtLength(p.offset, 2)}`);
const translation = (v: Vec3) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, v[0], v[1], v[2], 1]);
const overlapsXY = (a: Box, b: Box, gap: number) => a.min[0] < b.max[0] + gap && b.min[0] < a.max[0] + gap && a.min[1] < b.max[1] + gap && b.min[1] < a.max[1] + gap;
const shift = (b: Box, d: Vec3): Box => ({ min: b.min.map((v, k) => v + d[k]) as Vec3, max: b.max.map((v, k) => v + d[k]) as Vec3 });

export const cutPart: Command<CutParams> = registerCommand<CutParams>({
  id: 'parts.cut',
  palette: 'panel',
  label: 'Cut part',
  announce: true,
  describe: (p, before) => `Cut ${whatParts(before, [p.partId])} at ${where(p)}${(p.keep ?? 'both') === 'both' ? '' : `, keep ${sideName(p, p.keep as 'above' | 'below')}`}`,
  stages: ['inspect', 'place'],
  isAvailable: (ctx) => ctx.selection.some((i) => ctx.build.instances[i]),
  async preview(ctx, p) {
    const { partId, axis, offset, keep = 'both' } = p;
    const part = ctx.build.parts[partId];
    if (!part) throw new Error('Select a part to cut');
    const r = await cutOf(part.meshId, axis, offset);
    if (!r?.preview || r.pieces.length < 2) throw new Error('The plane does not cross the part');
    if (keep !== 'both') {
      const kept = r.pieces.find((x) => x.side === keep)!;
      setPreviewMessage(`Keeps the ${sideName(p, keep)} of ${part.name}; every copy is cut.`);
      return { dispose: previewHost().swapMeshes(new Map([[partId, { meshId: kept.meshId }]])) };
    }
    setPreviewMessage(`Cuts ${part.name} ${plane(p)} into ${sideName(p, 'below')} and ${sideName(p, 'above')} (highlighted). The ${sideName(p, 'above')} piece then moves beside it. Every copy is cut.`);
    return { dispose: previewHost().swapMeshes(new Map([[partId, { meshId: r.preview.meshId, highlight: r.preview.highlight }]])) };
  },
  async apply(ctx, p) {
    const { partId, axis, offset, keep = 'both' } = p;
    const part = ctx.build.parts[partId];
    if (!part) throw new Error('Select a part to cut');
    const r = await abortable(cutOf(part.meshId, axis, offset), ctx.signal);
    if (ctx.signal.aborted || !r) return [];
    if (r.pieces.length < 2) throw new Error('The plane does not cross the part');
    const pieces = r.pieces.filter((x) => keep === 'both' || x.side === keep);
    const copies = Object.values(ctx.build.instances).filter((i) => i.partId === partId);
    const cutIds = new Set(copies.map((c) => c.id));
    const gap = Math.max(ctx.machine.defaults.minSpacing > 0 ? ctx.machine.defaults.minSpacing : ctx.build.settings.spacing, 1);
    const vol = effectiveVolume(ctx.machine, ctx.build.machineOverrides.buildVolume);
    const area: Box | undefined = vol.known ? vol.plate : undefined;
    const boxOf = (meshId: Id, t: ArrayLike<number>) => { const info = meshes.info(meshId) ?? ctx.geometry.info(meshId); return info ? worldBounds(info.bounds, t) : undefined; };
    const taken: Box[] = Object.values(ctx.build.instances).filter((i) => !cutIds.has(i.id)).map((i) => boxOf(ctx.build.parts[i.partId]?.meshId, i.transform)).filter((b): b is Box => !!b);
    const inArea = (b: Box) => !area || (b.min[0] >= area.min[0] && b.max[0] <= area.max[0] && b.min[1] >= area.min[1] && b.max[1] <= area.max[1]);
    const free = (b: Box) => inArea(b) && taken.every((t) => !overlapsXY(b, t, gap));
    // which way the moved piece goes first: along the cut when the plane stands upright, else to the right
    const dirs: Vec3[] = p.view?.axis === 'y' ? [[0, 1, 0], [1, 0, 0], [0, -1, 0], [-1, 0, 0]] : [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]];

    const placed: { copy: typeof copies[number]; transforms: Mat4[] }[] = [];
    for (const c of copies) {
      // a locked copy stays exactly where it is: its pieces too
      if (c.locked) { placed.push({ copy: c, transforms: pieces.map((piece) => multiply(c.transform, translation(piece.offset ?? [0, 0, 0]))) }); continue; }
      const base = (await abortable(exactWorldBounds(part.meshId, c.transform), ctx.signal))?.min[2];
      if (ctx.signal.aborted || base === undefined) return [];
      const ts: Mat4[] = [], lift: number[] = [];
      for (const piece of pieces) {
        let t = multiply(c.transform, translation(piece.offset ?? [0, 0, 0]));
        const pb = await abortable(exactWorldBounds(piece.meshId, t), ctx.signal);
        if (ctx.signal.aborted || !pb) return [];
        lift.push(pb.min[2] - base);
        // a piece that hangs above the copy's base comes down to it
        if (pb.min[2] - base > 1e-4) t = translate(t, [0, 0, base - pb.min[2]]);
        ts.push(t);
      }
      if (ts.length === 2) {
        // the piece that hung higher moves (a cut across Z: the top); across X or Y, the far one
        const move = lift[1] >= lift[0] - 1e-4 ? 1 : 0, stay = 1 - move;
        const sb = boxOf(pieces[stay].meshId, ts[stay]), mb = boxOf(pieces[move].meshId, ts[move]);
        if (sb && mb) {
          taken.push(sb);
          let spot: Vec3 | undefined;
          for (const d of dirs) {
            // just clear of the staying piece along d, centred on it across d
            const to: Vec3 = [0, 0, 0];
            for (const k of [0, 1]) {
              const sc = (sb.min[k] + sb.max[k]) / 2, mc = (mb.min[k] + mb.max[k]) / 2;
              to[k] = d[k] > 0 ? sb.max[k] + gap - mb.min[k] : d[k] < 0 ? sb.min[k] - gap - mb.max[k] : sc - mc;
            }
            if (free(shift(mb, to))) { spot = to; break; }
          }
          if (!spot && area) {
            const [at] = placeOnPlate([{ x: mb.max[0] - mb.min[0], y: mb.max[1] - mb.min[1] }], area, taken, gap);
            spot = [at[0] - (mb.min[0] + mb.max[0]) / 2, at[1] - (mb.min[1] + mb.max[1]) / 2, 0];
          }
          if (spot) { ts[move] = translate(ts[move], spot); taken.push(shift(mb, spot)); }
          else taken.push(mb);
        }
      } else {
        const b = boxOf(pieces[0].meshId, ts[0]);
        if (b) taken.push(b);
      }
      placed.push({ copy: c, transforms: ts });
    }

    return edit(ctx.build, (d) => {
      pieces.forEach((piece, k) => {
        const pid = newId('part');
        d.parts[pid] = { ...structuredClone({ ...part, analysis: undefined }), id: pid, name: keep === 'both' ? `${part.name} (${sideName(p, piece.side)})` : part.name, meshId: piece.meshId, analysis: piece.analysis, quantity: copies.length };
        for (const { copy, transforms } of placed) {
          const iid = newId('inst');
          const labels = labelsForPiece(copy.labels, AXIS[axis], offset, piece.side, piece.offset);
          d.instances[iid] = { id: iid, partId: pid, transform: transforms[k], locked: copy.locked, ...(labels && { labels }) };
        }
      });
      for (const c of copies) delete d.instances[c.id];
      delete d.parts[partId];
    });
  },
  selectAfter: (_c, _p, patches) => patches.filter((p) => p.path[0] === 'instances' && p.op === 'add').map((p) => String(p.path[1])),
});
