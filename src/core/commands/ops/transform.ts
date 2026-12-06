import * as THREE from 'three';
import type { Build, Command, CommandContext, Id, Mat4, Vec3 } from '../../model/types';
import { edit, newId } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { toMat4, toMatrix4, translate } from '../../model/mat4';
import { instanceBounds, type Box } from '../../model/bounds';
import { placeOnPlate } from '../../model/arrange';
import { effectiveVolume } from '../../../machines';
import { exactWorldBounds } from '../../../geometry/client';
import { previewHost, setPreviewMessage } from '../preview';
import { diffBuilds, newCopies, whatCopies } from '../../model/diff';

/** `keepBottom`: each copy's lowest point stays at the height it had (exact, from the worker mesh). */
export interface TransformParams { transforms: Record<Id, number[] | Mat4>; keepBottom?: boolean }

const unlocked = (ctx: Parameters<Command['isAvailable']>[0]) => ctx.selection.filter((id) => ctx.build.instances[id] && !ctx.build.instances[id].locked);

function setTransforms(id: string, label: string, shortcut?: string, preview?: Command<TransformParams>['preview']): Command<TransformParams> {
  return registerCommand<TransformParams>({
    id, label, shortcut, palette: 'hidden', preview,
    describe: ({ transforms }, before) => `${label} ${whatCopies(before, Object.keys(transforms))}`,
    stages: ['place', 'inspect', 'import'],
    isAvailable: (ctx) => unlocked(ctx).length > 0,
    async apply(ctx, { transforms, keepBottom }) {
      const out: [Id, Mat4][] = [];
      for (const [iid, m] of Object.entries(transforms)) {
        const inst = ctx.build.instances[iid];
        if (!inst || inst.locked) continue;
        if (m.length !== 16 || Array.from(m).some((v) => !Number.isFinite(v))) throw new Error('Invalid transform');
        let t: Mat4 = new Float32Array(Array.from(m));
        if (keepBottom) {
          const meshId = ctx.build.parts[inst.partId].meshId;
          const before = await abortable(exactWorldBounds(meshId, inst.transform), ctx.signal);
          const after = await abortable(exactWorldBounds(meshId, t), ctx.signal);
          if (ctx.signal.aborted || !before || !after) return [];
          t = translate(t, [0, 0, before.min[2] - after.min[2]]);
        }
        out.push([iid, t]);
      }
      return edit(ctx.build, (d) => { for (const [iid, t] of out) d.instances[iid].transform = t; });
    },
  });
}

/** Gizmo drags and numeric edits commit through these (one history entry per gesture or edit). */
export const moveInstances = setTransforms('instances.move', 'Move', 'W');
export const rotateInstances = setTransforms('instances.rotate', 'Rotate', 'E');
/** One copy at its own scale (Scale part › This copy only): previewed, since it changes the size of what is printed. */
export const scaleInstances = setTransforms('instances.scale', 'Scale', 'R', async (ctx, { transforms }) => {
  const moves = new Map(Object.entries(transforms).filter(([iid]) => ctx.build.instances[iid] && !ctx.build.instances[iid].locked));
  const n = Object.values(ctx.build.instances).filter((i) => [...moves.keys()].some((m) => ctx.build.instances[m].partId === i.partId)).length - moves.size;
  setPreviewMessage(n > 0 ? `Only this copy changes size; the other ${n === 1 ? 'copy keeps' : `${n} copies keep`} the part's size.` : 'This copy changes size.');
  return { dispose: previewHost().moveInstances(moves) };
});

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
  describe: (_p, before, after) => { const d = diffBuilds(before, after).added; return `Duplicate ${newCopies(after, d)}`; },
  stages: ['import', 'inspect', 'place'],
  isAvailable: (ctx) => ctx.selection.length > 0,
  async apply(ctx) {
    const ids = ctx.selection.filter((id) => ctx.build.instances[id]);
    const boxes = boxesOf(ctx, ids);
    const existing = boxesOf(ctx, Object.keys(ctx.build.instances)).filter((b): b is Box => !!b);
    // each duplicate takes the free spot nearest its original (journey review W12)
    const near = ids.map((id, k): [number, number] => { const b = boxes[k], t = ctx.build.instances[id].transform; return b ? [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2] : [t[12], t[13]]; });
    const spots = placeOnPlate(boxes.map((b) => ({ x: b ? b.max[0] - b.min[0] : 10, y: b ? b.max[1] - b.min[1] : 10 })), plateArea(ctx), existing, undefined, undefined, undefined, near);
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

/** Lowers (or raises) each copy so its lowest point touches the plate. Exact, from the mesh in the worker. */
async function dropApply(ctx: CommandContext, ids: Id[]) {
  const moves: [Id, number][] = [];
  for (const id of ids) {
    const i = ctx.build.instances[id];
    const b = await abortable(exactWorldBounds(ctx.build.parts[i.partId].meshId, i.transform), ctx.signal);
    if (!b) return [];
    if (Math.abs(b.min[2]) > 1e-4) moves.push([id, -b.min[2]]);
  }
  return edit(ctx.build, (d) => { for (const [id, dz] of moves) d.instances[id].transform = translate(d.instances[id].transform, [0, 0, dz]); });
}
const dropWords = {
  describe: (_p: unknown, before: Readonly<Build>, after: Readonly<Build>) => `Drop ${whatCopies(before, diffBuilds(before, after).changed)} to plate`,
  result: (_p: unknown, before: Readonly<Build>, after: Readonly<Build>) => `Dropped ${whatCopies(before, diffBuilds(before, after).changed)} to the plate`,
};

/** Drops the selected copies to the plate. */
export const dropToFloor: Command<void> = registerCommand<void>({
  id: 'instances.dropToFloor',
  label: 'Drop to plate',
  announce: true,
  ...dropWords,
  stages: ['place'],
  isAvailable: (ctx) => unlocked(ctx).length > 0,
  apply: (ctx) => dropApply(ctx, unlocked(ctx)),
});

/**
 * Drops the copies an issue names, leaving the selection alone (docs/design-system.md, "Fix buttons": a fix never
 * replaces the selection to do its work). Not in the palette: it needs the issue's copies.
 */
export interface DropCopiesParams { ids: Id[] }
export const dropCopies: Command<DropCopiesParams> = registerCommand<DropCopiesParams>({
  id: 'instances.dropCopies',
  label: 'Drop to plate',
  palette: 'hidden',
  announce: true,
  ...dropWords,
  stages: ['place'],
  isAvailable: (ctx) => Object.values(ctx.build.instances).some((i) => !i.locked),
  apply: (ctx, { ids }) => dropApply(ctx, ids.filter((id) => ctx.build.instances[id] && !ctx.build.instances[id].locked)),
});

/** New transforms for arranging the selected (or all) unlocked instances on the plate, keeping their orientation. */
function arrangement(ctx: Parameters<Command['isAvailable']>[0], p?: ArrangeParams | void): Map<Id, Float32Array> {
  const sel = p?.all ? [] : unlocked(ctx);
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

/** `all`: every unlocked copy whatever is selected (the Place panel says which it means). */
export interface ArrangeParams { all?: boolean }

/** Lays the selected (or all) unlocked instances out on the plate again. Previewed: it can move every copy. */
export const arrangeOnPlate: Command<ArrangeParams | void> = registerCommand<ArrangeParams | void>({
  id: 'instances.arrange',
  label: 'Arrange on plate',
  announce: true,
  describe: (_p, before, after) => `Arrange ${whatCopies(before, diffBuilds(before, after).changed)} on plate`,
  stages: ['place'],
  isAvailable: (ctx) => Object.values(ctx.build.instances).some((i) => !i.locked),
  async preview(ctx, p) {
    const moves = arrangement(ctx, p);
    setPreviewMessage(`${moves.size} ${moves.size === 1 ? 'copy moves' : 'copies move'} to free spots on the plate.`);
    return { dispose: previewHost().moveInstances(moves) };
  },
  async apply(ctx, p) {
    const moves = arrangement(ctx, p);
    return edit(ctx.build, (d) => { for (const [id, m] of moves) d.instances[id].transform = m; });
  },
});

// ---------------------------------------------------------------- rotate by intent

export type Axis = 'x' | 'y' | 'z';
export interface TurnParams { axis: Axis; degrees: number; ids?: Id[] }
export interface LayFlatParams { ids: Id[]; localNormal: Vec3 }

const AXES: Record<Axis, THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

/** `rot` applied about the copy's world-box centre, with the copy's lowest point kept at the same height. */
async function turnInPlace(ctx: Parameters<Command['isAvailable']>[0] & { signal: AbortSignal }, id: Id, rot: THREE.Matrix4): Promise<Mat4 | undefined> {
  const i = ctx.build.instances[id];
  const meshId = ctx.build.parts[i.partId].meshId;
  const before = await abortable(exactWorldBounds(meshId, i.transform), ctx.signal);
  if (!before) return undefined;
  const c = new THREE.Vector3(...before.min).add(new THREE.Vector3(...before.max)).multiplyScalar(0.5);
  const about = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(rot).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  const m = toMat4(about.multiply(toMatrix4(i.transform)));
  // a quarter turn leaves 1e-17 where a 0 belongs: keep the matrix clean so the numbers read 0 and 90
  for (let k = 0; k < 12; k++) if (Math.abs(m[k]) < 1e-6) m[k] = 0;
  const after = await abortable(exactWorldBounds(meshId, m), ctx.signal);
  if (!after) return undefined;
  return translate(m, [0, 0, before.min[2] - after.min[2]]);
}

const AXIS_NAME: Record<Axis, string> = { x: 'X', y: 'Y', z: 'Z' };

/** Turns each selected copy by a fixed angle about a world axis through its centre; its bottom stays where it was. */
export const turnInstances: Command<TurnParams> = registerCommand<TurnParams>({
  id: 'instances.turn',
  label: 'Turn',
  palette: 'hidden',
  describe: ({ axis, degrees }, before, after) => `Turn ${whatCopies(before, diffBuilds(before, after).changed)} ${degrees}° about ${AXIS_NAME[axis]}`,
  stages: ['place', 'inspect', 'import'],
  isAvailable: (ctx) => unlocked(ctx).length > 0,
  async apply(ctx, { axis, degrees, ids }) {
    if (!AXES[axis] || !Number.isFinite(degrees)) throw new Error('Invalid turn');
    const rot = new THREE.Matrix4().makeRotationAxis(AXES[axis], THREE.MathUtils.degToRad(degrees));
    const out: [Id, Mat4][] = [];
    for (const id of (ids ?? ctx.selection).filter((x) => ctx.build.instances[x] && !ctx.build.instances[x].locked)) {
      const m = await turnInPlace(ctx, id, rot);
      if (!m) return [];
      out.push([id, m]);
    }
    return edit(ctx.build, (d) => { for (const [id, m] of out) d.instances[id].transform = m; });
  },
});

/** The world-space direction of a part-space normal under a copy's transform (inverse transpose). */
export function worldNormal(transform: ArrayLike<number>, local: Vec3): THREE.Vector3 {
  const n = new THREE.Matrix3().getNormalMatrix(toMatrix4(transform));
  return new THREE.Vector3(...local).applyMatrix3(n).normalize();
}

/** Turns each copy so the given face (a normal in part space) points straight down; its bottom stays where it was. */
export const layFlat: Command<LayFlatParams> = registerCommand<LayFlatParams>({
  id: 'instances.layFlat',
  label: 'Lay flat',
  palette: 'hidden',
  describe: (_p, before, after) => `Lay ${whatCopies(before, diffBuilds(before, after).changed)} flat`,
  stages: ['place', 'inspect', 'import'],
  isAvailable: (ctx) => unlocked(ctx).length > 0,
  async apply(ctx, { ids, localNormal }) {
    if (localNormal.length !== 3 || localNormal.some((v) => !Number.isFinite(v)) || Math.hypot(...localNormal) < 1e-9) throw new Error('Invalid face');
    const down = new THREE.Vector3(0, 0, -1);
    const out: [Id, Mat4][] = [];
    for (const id of ids.filter((x) => ctx.build.instances[x] && !ctx.build.instances[x].locked)) {
      const n = worldNormal(ctx.build.instances[id].transform, localNormal);
      if (n.dot(down) > 1 - 1e-9) continue; // already down
      const m = await turnInPlace(ctx, id, new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(n, down)));
      if (!m) return [];
      out.push([id, m]);
    }
    return edit(ctx.build, (d) => { for (const [id, m] of out) d.instances[id].transform = m; });
  },
});
