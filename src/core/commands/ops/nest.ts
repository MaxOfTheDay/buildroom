/**
 * build.autoNest: packs every unlocked copy into the build volume (3D heightmap nest in a
 * worker), or only the copies in `ids` (an issue's fix: "Nest 2 copies apart") or the selection. Locked copies and
 * the ones left out stay where they are and are packed around. The preview shows the
 * best packing so far and keeps improving; Apply commits the one on screen.
 */
import { fmtLength } from '../../units';
import type { Command, CommandContext, Id, PreviewHandle } from '../../model/types';
import { edit } from '../../model/build';
import { scene } from '../../model/store';
import { registerCommand } from '../registry';
import { effectiveVolume } from '../../../machines';
import { effectiveSpacing } from '../../place/settings';
import { previewHost, setPreviewItems, setPreviewMessage } from '../preview';
import type { AutoNestRequest } from '../../../geometry/worker';
import type { AutoNestResult } from '../../../nesting/auto-nest';
import { diffBuilds, whatCopies } from '../../model/diff';
import { getTechnology } from '../../../tech';
import { meshes, boxMesh } from '../../../geometry/client';
import { worldBounds } from '../../model/bounds';
import { issuesStore } from '../../issues/store';

/** Machine keep-out zones as fixed boxes the nest packs around (main-thread meshes, adopted by the worker). */
function keepOutObstacles(machine: CommandContext['machine']): AutoNestRequest['fixed'] {
  return machine.keepOut.map((k) => {
    const id = `keepout_${[...k.min, ...k.max].map((v) => v.toFixed(3)).join('_')}`;
    if (!meshes.info(id)) meshes.addMesh(id, boxMesh(k.max[0] - k.min[0], k.max[1] - k.min[1], k.max[2] - k.min[2]));
    return { meshId: id, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (k.min[0] + k.max[0]) / 2, (k.min[1] + k.max[1]) / 2, k.min[2], 1] };
  });
}

export interface NestParams { selectionOnly?: boolean; ids?: Id[] }

/** The copies a nest moves: `ids`, else the selection (selectionOnly), else all; locked ones never. */
export function nestChosen(ctx: Pick<CommandContext, 'build' | 'selection'>, p: NestParams): Id[] {
  const from = p.ids ?? (p.selectionOnly ? ctx.selection : Object.keys(ctx.build.instances));
  return from.filter((id) => ctx.build.instances[id] && !ctx.build.instances[id].locked);
}
const partial = (ctx: Pick<CommandContext, 'build' | 'selection'>, p: NestParams) => !!p.ids || !!p.selectionOnly;

export type NestRunner = (req: AutoNestRequest, onImprove: (r: AutoNestResult) => void, signal?: AbortSignal) => Promise<AutoNestResult | undefined>;
let runner: NestRunner = async (req, onImprove, signal) => {
  const { geometryWorker, ensureInWorker } = await import('../../../geometry/client');
  const { proxy } = await import('comlink');
  await ensureInWorker(new Set([...req.groups.map((g) => g.meshId), ...req.fixed.map((f) => f.meshId)]));
  const w = geometryWorker();
  const stop = () => void w.cancelNest();
  signal?.addEventListener('abort', stop);
  try { return await w.autoNest(req, proxy(onImprove)); } finally { signal?.removeEventListener('abort', stop); }
};
/** Tests: run the nest without a worker. */
export const setNestRunner = (r: NestRunner) => { runner = r; };

const PREVIEW_BUDGET_MS = 30_000;
const APPLY_BUDGET_MS = 8_000;

function request(ctx: CommandContext, params: NestParams, budget: number): AutoNestRequest {
  const b = ctx.build;
  // a cylindrical chamber nests into the square inscribed in it (the heightmap nest packs boxes)
  const v = effectiveVolume(ctx.machine, b.machineOverrides.buildVolume);
  const spacing = effectiveSpacing(ctx.machine, b.settings).value;
  const { rotations, voxel } = b.settings;
  const chosen = new Set(nestChosen(ctx, params));
  const groups = new Map<string, AutoNestRequest['groups'][number]>();
  const fixed: AutoNestRequest['fixed'] = [];
  for (const inst of Object.values(b.instances)) {
    const part = b.parts[inst.partId];
    if (!part) continue;
    if (inst.locked || !chosen.has(inst.id)) { fixed.push({ meshId: part.meshId, matrix: Array.from(inst.transform) }); continue; }
    const linear = Array.from(inst.transform, (x, k) => (k >= 12 && k < 15 ? 0 : +x.toFixed(5)));
    const key = `${part.meshId}|${linear.join(',')}`;
    const det = linear[0] * (linear[5] * linear[10] - linear[9] * linear[6]) - linear[4] * (linear[1] * linear[10] - linear[9] * linear[2]) + linear[8] * (linear[1] * linear[6] - linear[5] * linear[2]);
    const g = groups.get(key) ?? { meshId: part.meshId, linear, instanceIds: [], volume: Math.abs(det) * (part.analysis?.volume ?? 0) };
    g.instanceIds.push(inst.id);
    groups.set(key, g);
  }
  fixed.push(...keepOutObstacles(ctx.machine));
  return {
    groups: [...groups.values()],
    fixed,
    options: { volume: { x: v.plate.max[0] - v.plate.min[0], y: v.plate.max[1] - v.plate.min[1], z: v.size.z }, origin: [v.plate.min[0], v.plate.min[1]], spacing, wallMargin: spacing, rotations, voxel, timeBudgetMs: budget },
  };
}

/** The build as it is before the nest: its height (box bounds) and how many copies stick out of the volume. */
export interface NestNow { height: number; outside: number; moving?: number; staysOutside?: number }
export function buildNow(ctx: Pick<CommandContext, 'build' | 'machine' | 'geometry'>, chosen?: readonly Id[]): NestNow {
  let height = 0;
  for (const inst of Object.values(ctx.build.instances)) {
    const info = ctx.geometry.info(ctx.build.parts[inst.partId]?.meshId ?? '');
    if (!info) continue;
    const b = worldBounds(info.bounds, inst.transform);
    height = Math.max(height, b.max[2]);
  }
  // the exact check's verdict (box corners would count turned or round copies near a wall)
  const out = new Set(issuesStore.getState().issues.filter((i) => i.kind === 'out-of-volume' && i.instanceId && ctx.build.instances[i.instanceId]).map((i) => i.instanceId));
  if (!chosen) return { height, outside: out.size };
  // a nest of some copies: the others outside stay there, and the sentence says so
  const moving = new Set(chosen);
  return { height, outside: [...out].filter((id) => moving.has(id!)).length, moving: moving.size, staysOutside: [...out].filter((id) => !moving.has(id!)).length };
}

/** The preview's sentence, compared with the build as it is now, so a worse result never reads as a plain success. */
export function describeNest(r: Pick<AutoNestResult, 'unplaced' | 'buildHeight' | 'density' | 'pass' | 'passes'>, now?: NestNow) {
  // figures, not a sentence: the bar shares the viewport with its overlays, and Cancel must stay in reach
  const n = r.unplaced.length;
  const copies = (k: number) => `${k} ${k === 1 ? 'copy' : 'copies'}`;
  const stay = now?.staysOutside ? ` · ${now.staysOutside} other ${now.staysOutside === 1 ? 'copy stays' : 'copies stay'} outside` : '';
  const fit = now?.moving !== undefined
    // some copies: say how many move and what they leave as it is, never "Everything fits" for the whole build
    ? (n ? `${copies(n)} of ${copies(now.moving)} ${n === 1 ? 'does' : 'do'} not fit` : `Moves ${copies(now.moving)}, all inside`) + stay
    : n ? `${copies(n)} ${n === 1 ? 'does' : 'do'} not fit${now && now.outside !== n ? ` (${now.outside} now)` : ''}` : now?.outside ? `Everything fits (${copies(now.outside)} outside now)` : 'Everything fits';
  const dh = now && now.height > 0 ? r.buildHeight - now.height : 0;
  const vs = Math.abs(dh) < 0.5 ? '' : ` (${dh > 0 ? '+' : '−'}${fmtLength(Math.abs(dh), 0)})`;
  // the worker's density counts the moved copies only, so a partial nest leaves it out
  const density = now?.moving !== undefined ? '' : ` · density ${(r.density * 100).toFixed(1)} %`;
  return `${fit} · height ${fmtLength(r.buildHeight, 0)}${vs}${density}${r.pass < r.passes ? ` · pass ${r.pass} of ${r.passes}…` : ''}`;
}
const describe = (r: AutoNestResult) => describeNest(r);

/**
 * A nest of named copies lists them part by part in the preview bar (fix buttons rule 4): how many copies of each move
 * and how many still don't fit. Unticking a part leaves its copies where they are.
 */
function listNested(ctx: CommandContext, ids: Id[], r: Pick<AutoNestResult, 'unplaced'>) {
  const byPart = new Map<Id, Id[]>();
  for (const id of ids) {
    const i = ctx.build.instances[id];
    if (!i || i.locked) continue;
    byPart.set(i.partId, [...(byPart.get(i.partId) ?? []), id]);
  }
  if (byPart.size < 2 && !scene.getState().preview?.items) return;
  const unplaced = new Set(r.unplaced);
  const copies = (k: number) => `${k} ${k === 1 ? 'copy' : 'copies'}`;
  setPreviewItems([...byPart].map(([pid, list]) => {
    const out = list.filter((id) => unplaced.has(id)).length;
    return { id: pid, name: ctx.build.parts[pid]?.name ?? 'Part', copies: list, change: `moves ${copies(list.length)}${out ? `, ${out} ${out === 1 ? 'does' : 'do'} not fit` : ''}` };
  }), (on) => ({ ids: on.flatMap((i) => i.copies) }));
}

/** Best result per build, from the preview: Apply commits exactly what is on screen. */
let shown: { build: unknown; key: string; result: AutoNestResult } | undefined;
const settingsKey = (ctx: CommandContext, p: NestParams) => JSON.stringify([ctx.build.settings, effectiveSpacing(ctx.machine, ctx.build.settings), partial(ctx, p) ? nestChosen(ctx, p) : null]);

/**
 * Why auto-nest can't run now, or null when it can. The Place panel says this reason, so a build whose every copy
 * is locked is not told it lacks a build volume.
 */
export function autoNestBlocker(ctx: Pick<CommandContext, 'build' | 'machine'>): 'technology' | 'volume' | 'nothing' | 'locked' | null {
  if (getTechnology(ctx.build.technology)?.placement.mode !== 'volume-3d') return 'technology';
  if (!effectiveVolume(ctx.machine, ctx.build.machineOverrides.buildVolume).known) return 'volume';
  const copies = Object.values(ctx.build.instances);
  if (!copies.length) return 'nothing';
  if (!copies.some((i) => !i.locked)) return 'locked';
  return null;
}

export const autoNest: Command<NestParams> = registerCommand<NestParams>({
  id: 'build.autoNest',
  palette: 'preview',
  label: 'Auto-nest',
  announce: true,
  describe: (_p, before, after) => `Auto-nest ${whatCopies(before, diffBuilds(before, after).changed)}`,
  result: (_p, before, after) => `Nested ${whatCopies(before, diffBuilds(before, after).changed)}`,
  stages: ['place'],
  // 3D nesting fills the volume: only for technologies that place that way (not plate-2d)
  isAvailable: (ctx) => autoNestBlocker(ctx) === null,
  defaultParams: () => ({}),
  async preview(ctx, params): Promise<PreviewHandle> {
    const abort = new AbortController();
    let undraw = () => {};
    let first: (() => void) | undefined;
    const firstResult = new Promise<void>((res) => { first = res; });
    const key = settingsKey(ctx, params);
    const now = buildNow(ctx, partial(ctx, params) ? nestChosen(ctx, params) : undefined);
    const done = runner(request(ctx, params, PREVIEW_BUDGET_MS), (r) => {
      if (abort.signal.aborted) return;
      shown = { build: ctx.build, key, result: r };
      undraw();
      undraw = previewHost().moveInstances(new Map(Object.entries(r.transforms)));
      first?.();
      setPreviewMessage(describeNest(r, now));
      if (params.ids) listNested(ctx, params.ids, r);
    }, abort.signal).then((r) => { if (r && !abort.signal.aborted) setPreviewMessage(describeNest({ ...r, pass: r.passes }, now)); first?.(); });
    await Promise.race([firstResult, done]);
    if (!shown || shown.build !== ctx.build) throw new Error('Nothing could be placed. Check the build volume and the spacing.');
    return { dispose() { abort.abort(); undraw(); } };
  },
  async apply(ctx, params) {
    let r = shown && shown.build === ctx.build && shown.key === settingsKey(ctx, params) ? shown.result : undefined;
    if (!r) {
      ctx.progress(0, 'Packing the build…');
      r = await runner(request(ctx, params, APPLY_BUDGET_MS), (x) => ctx.progress(x.pass / x.passes, describe(x)), ctx.signal);
    }
    if (!r || ctx.signal.aborted) return [];
    const t = r.transforms;
    return edit(ctx.build, (d) => {
      for (const [id, m] of Object.entries(t) as [Id, number[]][]) if (d.instances[id] && !d.instances[id].locked) d.instances[id].transform = new Float32Array(m);
    });
  },
});
