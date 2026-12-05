import type { Command, Id, Mat4 } from '../../model/types';
import { edit, newId } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { translate } from '../../model/mat4';
import { instanceBounds, type Box } from '../../model/bounds';
import { placeOnPlate } from '../../model/arrange';
import { effectiveVolume } from '../../../machines';
import { exactWorldBounds } from '../../../geometry/client';
import { previewHost, setPreviewMessage } from '../preview';
import { diffBuilds, whatCopies } from '../../model/diff';

export interface TransformParams { transforms: Record<Id, number[] | Mat4> }

const unlocked = (ctx: Parameters<Command['isAvailable']>[0]) => ctx.selection.filter((id) => ctx.build.instances[id] && !ctx.build.instances[id].locked);

function setTransforms(id: string, label: string, shortcut?: string): Command<TransformParams> {
  return registerCommand<TransformParams>({
    id, label, shortcut, palette: 'hidden',
    describe: ({ transforms }, before) => `${label} ${whatCopies(before, Object.keys(transforms))}`,
    stages: ['place', 'inspect', 'import'],
    isAvailable: (ctx) => unlocked(ctx).length > 0,
    async apply(ctx, { transforms }) {
      return edit(ctx.build, (d) => {
        for (const [iid, m] of Object.entries(transforms)) {
          const inst = d.instances[iid];
          if (!inst || inst.locked) continue;
          if (m.length !== 16 || Array.from(m).some((v) => !Number.isFinite(v))) throw new Error('Invalid transform');
          inst.transform = new Float32Array(Array.from(m));
        }
      });
    },
  });
}

/** Gizmo drags and numeric edits commit through these (one history entry per gesture or edit). */
export const moveInstances = setTransforms('instances.move', 'Move', 'W');
export const rotateInstances = setTransforms('instances.rotate', 'Rotate', 'E');
export const scaleInstances = setTransforms('instances.scale', 'Scale', 'R');

export const deleteInstances: Command<void> = registerCommand<void>({
  id: 'instances.delete',
  label: 'Remove',
  shortcut: 'Delete',
  announce: true,
  describe: (_p, before, after) => `Remove ${whatCopies(before, diffBuilds(before, after).removed)}`,
  stages: ['import', 'inspect', 'place'],
  isAvailable: (ctx) => unlocked(ctx).length > 0,
  async apply(ctx) {
    const ids = unlocked(ctx);
    return edit(ctx.build, (d) => {
      for (const id of ids) delete d.instances[id];
      // a part with no copies left goes too (its mesh stays in the store for undo)
      const used = new Set(Object.values(d.instances).map((i) => i.partId));
      for (const pid of Object.keys(d.parts)) if (!used.has(pid)) delete d.parts[pid];
      for (const p of Object.values(d.parts)) p.quantity = Object.values(d.instances).filter((i) => i.partId === p.id).length;
    });
  },
  selectAfter: () => [],
});

/** World footprint of each instance, for placing. */
const boxesOf = (ctx: Parameters<Command['isAvailable']>[0], ids: Id[]) => ids.map((id) => {
  const i = ctx.build.instances[id];
  return instanceBounds(ctx.geometry.info(ctx.build.parts[i.partId]?.meshId), i.transform);
});

function plateArea(ctx: Parameters<Command['isAvailable']>[0]): Box {
  const v = effectiveVolume(ctx.machine, ctx.build.machineOverrides.buildVolume);
  return v.known ? v.plate : { min: [-200, -200, 0], max: [200, 200, 0] };
}

export const duplicateInstances: Command<void> = registerCommand<void>({
  id: 'instances.duplicate',
  label: 'Duplicate',
  shortcut: 'Mod+D',
  describe: (_p, before, after) => { const d = diffBuilds(before, after).added; return `Duplicate ${whatCopies(after, d)}`; },
  stages: ['import', 'inspect', 'place'],
  isAvailable: (ctx) => ctx.selection.length > 0,
  async apply(ctx) {
    const ids = ctx.selection.filter((id) => ctx.build.instances[id]);
    const boxes = boxesOf(ctx, ids);
    const existing = boxesOf(ctx, Object.keys(ctx.build.instances)).filter((b): b is Box => !!b);
    const spots = placeOnPlate(boxes.map((b) => ({ x: b ? b.max[0] - b.min[0] : 10, y: b ? b.max[1] - b.min[1] : 10 })), plateArea(ctx), existing);
    return edit(ctx.build, (d) => {
      ids.forEach((id, k) => {
        const src = d.instances[id], b = boxes[k];
        const c = b ? [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2] : [src.transform[12], src.transform[13]];
        const nid = newId('inst');
        d.instances[nid] = { id: nid, partId: src.partId, locked: false, transform: translate(src.transform, [spots[k][0] - c[0], spots[k][1] - c[1], 0]) };
        d.parts[src.partId].quantity += 1;
      });
    });
  },
  selectAfter: (_c, _p, patches) => patches.filter((p) => p.path[0] === 'instances' && p.op === 'add').map((p) => String(p.path[1])),
});

/** Lowers (or raises) each selected instance so its lowest point touches the plate. Exact, from the mesh in the worker. */
export const dropToFloor: Command<void> = registerCommand<void>({
  id: 'instances.dropToFloor',
  label: 'Drop to plate',
  describe: (_p, before, after) => `Drop ${whatCopies(before, diffBuilds(before, after).changed)} to plate`,
  stages: ['place'],
  isAvailable: (ctx) => unlocked(ctx).length > 0,
  async apply(ctx) {
    const moves: [Id, number][] = [];
    for (const id of unlocked(ctx)) {
      const i = ctx.build.instances[id];
      const b = await abortable(exactWorldBounds(ctx.build.parts[i.partId].meshId, i.transform), ctx.signal);
      if (!b) return [];
      if (Math.abs(b.min[2]) > 1e-4) moves.push([id, -b.min[2]]);
    }
    return edit(ctx.build, (d) => { for (const [id, dz] of moves) d.instances[id].transform = translate(d.instances[id].transform, [0, 0, dz]); });
  },
});

/** New transforms for arranging the selected (or all) unlocked instances on the plate, keeping their orientation. */
function arrangement(ctx: Parameters<Command['isAvailable']>[0]): Map<Id, Float32Array> {
  const sel = unlocked(ctx);
  const ids = sel.length ? sel : Object.keys(ctx.build.instances).filter((id) => !ctx.build.instances[id].locked);
  const boxes = boxesOf(ctx, ids);
  const stay = boxesOf(ctx, Object.keys(ctx.build.instances).filter((id) => !ids.includes(id))).filter((b): b is Box => !!b);
  const spots = placeOnPlate(boxes.map((b) => ({ x: b ? b.max[0] - b.min[0] : 10, y: b ? b.max[1] - b.min[1] : 10 })), plateArea(ctx), stay);
  const out = new Map<Id, Float32Array>();
  ids.forEach((id, k) => {
    const b = boxes[k];
    if (b) out.set(id, translate(ctx.build.instances[id].transform, [spots[k][0] - (b.min[0] + b.max[0]) / 2, spots[k][1] - (b.min[1] + b.max[1]) / 2, -b.min[2]]));
  });
  return out;
}

/** Lays the selected (or all) unlocked instances out on the plate again. Previewed: it can move every copy. */
export const arrangeOnPlate: Command<void> = registerCommand<void>({
  id: 'instances.arrange',
  label: 'Arrange on plate',
  announce: true,
  describe: (_p, before, after) => `Arrange ${whatCopies(before, diffBuilds(before, after).changed)} on plate`,
  stages: ['place'],
  isAvailable: (ctx) => Object.values(ctx.build.instances).some((i) => !i.locked),
  async preview(ctx) {
    const moves = arrangement(ctx);
    setPreviewMessage(`${moves.size} ${moves.size === 1 ? 'copy moves' : 'copies move'} to free spots on the plate.`);
    return { dispose: previewHost().moveInstances(moves) };
  },
  async apply(ctx) {
    const moves = arrangement(ctx);
    return edit(ctx.build, (d) => { for (const [id, m] of moves) d.instances[id].transform = m; });
  },
});
