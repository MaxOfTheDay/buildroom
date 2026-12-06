/**
 * instances.label: gives each selected copy an engraved label (serial, job id). Labels are
 * data on the copy until export, where the 3MF writer engraves them, so placing and nesting stay
 * instanced and fast. `{n}` in the text numbers the copies (`{nn}`, `{nnn}` pad with zeros).
 * A copy can carry several labels: `slot` says which one this sets (past the end adds one).
 */
import { fmtLength } from '../../units';
import type { Command, Id, Instance, InstanceLabel, Vec3 } from '../../model/types';
import { edit } from '../../model/build';
import { registerCommand } from '../registry';
import { previewHost, setPreviewMessage } from '../preview';
import { whatCopies } from '../../model/diff';
import { meshes } from '../../../geometry/client';
import { partFaceFor } from '../../model/axes';
import { engravedText, missingChars, textWidth } from '../../../geometry/label-font';
import { labelOrder, type LabelOrder } from '../../model/label-order';

export type LabelFace = '+z' | '-z' | '+x' | '-x' | '+y' | '-y';
/** A spot clicked on a part, in part space: copies of that part put their label there instead of on `face`. */
export interface LabelSpot { partId: Id; point: Vec3; normal: Vec3 }
/**
 * `faceSpace: 'build'`: `face` is a side as each copy sits ('+z' = the side facing up), else a side of the part itself.
 * `spots` (or the older single `at`): a spot per part (clicked or suggested); copies of a part with a spot get it,
 * the rest go on `face`. `rotation` turns the text about the normal (degrees); `flat` keeps it off the surface's curve.
 * `slot`: which of a copy's labels this sets (0 = the first; at or past the end adds one). Empty text removes that
 * label, or every label of the copies when `slot` is left out.
 */
export interface LabelParams { ids: Id[]; text: string; slot?: number; face: LabelFace; faceSpace?: 'build' | 'part'; height: number; depth: number; start?: number; at?: LabelSpot; spots?: LabelSpot[]; rotation?: number; flat?: boolean; order?: LabelOrder; raised?: boolean }

type Placer = (meshId: Id, face: LabelFace) => Promise<{ point: Vec3; normal: Vec3 } | undefined>;
let placer: Placer = async (meshId, face) => {
  const { geometryWorker, ensureInWorker } = await import('../../../geometry/client');
  await ensureInWorker([meshId]);
  return geometryWorker().labelPoint(meshId, face);
};
/** Tests: place without a worker. */
export const setLabelPlacer = (p: Placer) => { placer = p; spots.clear(); };
const spots = new Map<string, Promise<{ point: Vec3; normal: Vec3 } | undefined>>();
meshes.onRelease((meshId) => { for (const k of spots.keys()) if (k.startsWith(`${meshId}|`)) spots.delete(k); });
const spot = (meshId: Id, face: LabelFace) => {
  const k = `${meshId}|${face}`;
  let p = spots.get(k);
  if (!p) { p = placer(meshId, face); spots.set(k, p); }
  return p;
};

/** What `{part}` reads for a part name: as written, spaces as -, only characters the label font has. */
export const partToken = (name: string) => [...name.trim().replace(/\s+/g, '-')].filter((c) => !missingChars(c).length).join('');
/** `{date}`: today as YYMMDD. */
export const dateToken = (d = new Date()) => `${String(d.getFullYear() % 100).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
/** `A-{nnn}` → `A-007` for n = 7; `{part}` → the part's name, `{date}` → YYMMDD */
export const labelText = (template: string, n: number, part?: string, date = dateToken()) => template
  .replace(/\{(n+)\}/g, (_, ns: string) => String(n).padStart(ns.length, '0'))
  .replace(/\{part\}/g, part === undefined ? '{part}' : partToken(part))
  .replace(/\{date\}/g, date);

type Resolved = InstanceLabel;
/** Width the text has along a part side: top and bottom run along X, the sides stay horizontal (as `frame` in geometry/label.ts). */
function sideWidth(size: Vec3, face: LabelFace): number {
  return face[1] === 'x' ? size[1] : size[0];
}

async function resolve(ctx: Parameters<Command['isAvailable']>[0], p: LabelParams, tooWide?: { text: string; width: number; room: number; part: string }[]): Promise<Map<Id, Resolved | undefined>> {
  if (!(p.height > 0.5 && p.height < 200) || !(p.depth > 0 && p.depth < 20)) throw new Error('Label height and depth must be positive');
  const out = new Map<Id, Resolved | undefined>();
  let n = p.start ?? 1;
  for (const id of labelOrder(ctx.build, p.ids, p.order, (m) => ctx.geometry.info(m))) {
    const inst = ctx.build.instances[id];
    const part = inst && ctx.build.parts[inst.partId];
    if (!part) continue;
    if (!p.text.trim()) { out.set(id, undefined); continue; }
    const face = p.faceSpace === 'build' ? partFaceFor(inst.transform, p.face) : p.face;
    const own = p.spots?.find((s) => s.partId === part.id) ?? (p.at?.partId === part.id ? p.at : undefined);
    const at = own ? { point: own.point, normal: own.normal } : await spot(part.meshId, face);
    if (!at) throw new Error(`No surface found on that side of ${part.name}`);
    const text = labelText(p.text, n, part.name);
    // a side has a known width; a clicked spot does not (the surface around it may be any shape)
    const info = ctx.geometry.info(part.meshId);
    if (tooWide && info && !own) {
      const size = [0, 1, 2].map((k) => info.bounds.max[k] - info.bounds.min[k]) as Vec3;
      const room = sideWidth(size, face), width = textWidth(text, p.height);
      if (width > room) tooWide.push({ text, width, room, part: part.name });
    }
    const turn = ((((p.rotation ?? 0) % 360) + 540) % 360) - 180; // -180…180, 0 left out so old labels stay equal
    out.set(id, { text, placement: { ...at, height: p.height, depth: p.depth, ...(turn ? { rotation: turn } : {}), ...(p.flat ? { flat: true } : {}), ...(p.raised ? { raised: true } : {}) }, template: p.text, start: p.start ?? 1, ...(own ? {} : { side: p.face }), ...(p.order === 'selection' ? { order: 'selection' as const } : {}) });
    n++;
  }
  return out;
}

/** A copy's labels after setting `slot` to `label` (undefined removes it; no slot and no label removes them all). */
export function withLabel(inst: Readonly<Instance>, slot: number | undefined, label: InstanceLabel | undefined): InstanceLabel[] | undefined {
  const list = [...(inst.labels ?? [])];
  if (label) { if (slot !== undefined && slot < list.length) list[slot] = label; else if (slot === undefined && list.length) list[0] = label; else list.push(label); }
  else if (slot === undefined) return undefined;
  else list.splice(slot, 1);
  return list.length ? list : undefined;
}

/** Number of labels on the copies (the most any one has). */
export const labelCount = (build: { instances: Record<Id, Instance> }, ids: Id[]) => Math.max(0, ...ids.map((i) => build.instances[i]?.labels?.length ?? 0));

export const labelInstances: Command<LabelParams> = registerCommand<LabelParams>({
  id: 'instances.label',
  palette: 'panel',
  label: 'Label',
  announce: true,
  describe: ({ ids, text, slot }, before) => (text ? `Label ${whatCopies(before, ids)} “${text}”` : `Remove ${slot === undefined ? 'labels' : 'a label'} from ${whatCopies(before, ids)}`),
  stages: ['place', 'validate'],
  isAvailable: (ctx) => ctx.selection.some((i) => ctx.build.instances[i]),
  async preview(ctx, params) {
    const wide: { text: string; width: number; room: number; part: string }[] = [];
    const labels = await resolve(ctx, params, wide);
    setPreviewMessage(labelMessage([...labels.values()].filter((l): l is Resolved => !!l).map((l) => l.text), params.depth, wide, params.raised));
    const lists = new Map([...labels].map(([id, l]) => [id, withLabel(ctx.build.instances[id], params.slot, l)]));
    return { dispose: previewHost().showLabels(lists) };
  },
  async apply(ctx, params) {
    const labels = await resolve(ctx, params);
    return edit(ctx.build, (d) => {
      for (const [id, l] of labels) {
        const inst = d.instances[id];
        if (!inst) continue;
        const list = withLabel(inst, params.slot, l);
        if (list) inst.labels = list; else delete inst.labels;
      }
    });
  },
});

/**
 * The Label preview's line: the text exactly as engraved (upper case, `·` for characters the font can't draw), and
 * what would not fit, so a label never runs off its side or loses letters unseen.
 */
export function labelMessage(texts: string[], depth: number, tooWide: { text: string; width: number; room: number; part: string }[] = [], raised = false): string {
  if (!texts.length) return 'Removing labels.';
  const first = engravedText(texts[0]), last = engravedText(texts.at(-1)!);
  let msg = `${raised ? 'Raises' : 'Engraves'} ${first === last ? first : `${first} … ${last}`} on ${texts.length} ${texts.length === 1 ? 'copy' : 'copies'}, ${fmtLength(depth, 2)} ${raised ? 'high' : 'deep'} in the exported file.`;
  const missing = [...new Set(texts.flatMap(missingChars))];
  if (missing.length) msg += ` The font has no ${missing.join(' ')}: ${missing.length === 1 ? 'it is' : 'they are'} left out.`;
  if (tooWide.length) {
    const w = tooWide.reduce((a, b) => (b.width - b.room > a.width - a.room ? b : a));
    msg += ` ${engravedText(w.text)} is ${fmtLength(w.width, 0)} wide, that side of ${w.part} ${fmtLength(w.room, 0)}: lower the text height.`;
  }
  return msg;
}
