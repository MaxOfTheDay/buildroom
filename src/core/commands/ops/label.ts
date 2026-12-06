/**
 * instances.label: gives each selected copy an engraved label (serial, job id). The label is
 * data on the copy until export, where the 3MF writer engraves it, so placing and nesting stay
 * instanced and fast. `{n}` in the text numbers the copies (`{nn}`, `{nnn}` pad with zeros).
 */
import { fmtLength } from '../../units';
import type { Command, Id, LabelPlacement, Vec3 } from '../../model/types';
import { edit } from '../../model/build';
import { registerCommand } from '../registry';
import { previewHost, setPreviewMessage } from '../preview';
import { whatCopies } from '../../model/diff';
import { meshes } from '../../../geometry/client';
import { partFaceFor } from '../../model/axes';

export type LabelFace = '+z' | '-z' | '+x' | '-x' | '+y' | '-y';
/** A spot clicked on a part, in part space: copies of that part put their label there instead of on `face`. */
export interface LabelSpot { partId: Id; point: Vec3; normal: Vec3 }
/** `faceSpace: 'build'`: `face` is a side as each copy sits ('+z' = the side facing up), else a side of the part itself. */
export interface LabelParams { ids: Id[]; text: string; face: LabelFace; faceSpace?: 'build' | 'part'; height: number; depth: number; start?: number; at?: LabelSpot }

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

/** What `{part}` reads for a part name: upper case, spaces as -, only characters the label font has. */
export const partToken = (name: string) => name.toUpperCase().replace(/\s+/g, '-').replace(/[^A-Z0-9\-_/+=]/g, '');
/** `{date}`: today as YYMMDD. */
export const dateToken = (d = new Date()) => `${String(d.getFullYear() % 100).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
/** `A-{nnn}` → `A-007` for n = 7; `{part}` → the part's name, `{date}` → YYMMDD */
export const labelText = (template: string, n: number, part?: string, date = dateToken()) => template
  .replace(/\{(n+)\}/g, (_, ns: string) => String(n).padStart(ns.length, '0'))
  .replace(/\{part\}/g, part === undefined ? '{part}' : partToken(part))
  .replace(/\{date\}/g, date);

async function resolve(ctx: Parameters<Command['isAvailable']>[0], p: LabelParams): Promise<Map<Id, { text: string; placement: LabelPlacement } | undefined>> {
  if (!(p.height > 0.5 && p.height < 200) || !(p.depth > 0 && p.depth < 20)) throw new Error('Label height and depth must be positive');
  const out = new Map<Id, { text: string; placement: LabelPlacement } | undefined>();
  let n = p.start ?? 1;
  for (const id of p.ids) {
    const inst = ctx.build.instances[id];
    const part = inst && ctx.build.parts[inst.partId];
    if (!part) continue;
    if (!p.text.trim()) { out.set(id, undefined); continue; }
    const face = p.faceSpace === 'build' ? partFaceFor(inst.transform, p.face) : p.face;
    const at = p.at?.partId === part.id ? { point: p.at.point, normal: p.at.normal } : await spot(part.meshId, face);
    if (!at) throw new Error(`No surface found on that side of ${part.name}`);
    out.set(id, { text: labelText(p.text, n++, part.name), placement: { ...at, height: p.height, depth: p.depth } });
  }
  return out;
}

export const labelInstances: Command<LabelParams> = registerCommand<LabelParams>({
  id: 'instances.label',
  palette: 'panel',
  label: 'Label',
  describe: ({ ids, text }, before) => (text ? `Label ${whatCopies(before, ids)} “${text}”` : `Remove labels from ${whatCopies(before, ids)}`),
  stages: ['place', 'validate'],
  isAvailable: (ctx) => ctx.selection.some((i) => ctx.build.instances[i]),
  async preview(ctx, params) {
    const labels = await resolve(ctx, params);
    const shown = [...labels.values()].filter(Boolean);
    setPreviewMessage(shown.length ? `Labelling ${shown.length} ${shown.length === 1 ? 'copy' : 'copies'}: ${shown[0]!.text}${shown.length > 1 ? ` … ${shown.at(-1)!.text}` : ''}. Engraved ${fmtLength(params.depth, 2)} deep when exported.` : 'Removing labels.');
    return { dispose: previewHost().showLabels(labels) };
  },
  async apply(ctx, params) {
    const labels = await resolve(ctx, params);
    return edit(ctx.build, (d) => {
      for (const [id, l] of labels) {
        if (!d.instances[id]) continue;
        if (l) d.instances[id].label = l; else delete d.instances[id].label;
      }
    });
  },
});
