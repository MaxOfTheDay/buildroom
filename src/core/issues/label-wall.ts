/**
 * Engraved labels must leave a wall behind them: the part's thickness under a label's middle (measured in the
 * geometry worker straight in from the spot, cached per mesh and spot) minus the engraving depth is compared with
 * the minimum wall. A label on a 0.8 mm wall engraved 0.5 mm deep left 0.3 mm and passed every check before.
 * Raised labels add material and are never flagged. One warning per copy, for its label that leaves the least.
 */
import type { Build, Id, Issue, Vec3 } from '../model/types';
import { fmtLength } from '../units';
import { meshes, geometryWorker, ensureInWorker } from '../../geometry/client';
import { ISSUE_HINTS } from './copy';

type Wall = (meshId: Id, point: Vec3, normal: Vec3) => Promise<number | undefined>;
let measure: Wall = async (meshId, point, normal) => { await ensureInWorker([meshId]); return geometryWorker().labelWall(meshId, point, normal); };
/** Tests: measure without a worker. */
export const setLabelWallMeasure = (w: Wall) => { measure = w; cache.clear(); };

const cache = new Map<Id, Map<string, number | 'pending'>>();
const listeners = new Set<() => void>();
let waiting = 0;
meshes.onRelease((id) => cache.delete(id));
/** Called when a measurement arrives. */
export function onLabelWall(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** Label walls being measured. */
export const pendingLabelWalls = () => waiting;

function wallFor(meshId: Id, point: Vec3, normal: Vec3): number | undefined {
  const key = [...point, ...normal].map((x) => Math.round(x * 1e4)).join(',');
  let byMesh = cache.get(meshId);
  if (!byMesh) cache.set(meshId, (byMesh = new Map()));
  const hit = byMesh.get(key);
  if (hit !== undefined) return hit === 'pending' ? undefined : hit;
  byMesh.set(key, 'pending');
  waiting++;
  const mine = byMesh;
  void measure(meshId, point, normal).then((t) => {
    if (cache.get(meshId) !== mine) return;
    if (t === undefined) mine.delete(key); else mine.set(key, t);
  }).catch(() => mine.delete(key)).finally(() => { waiting--; for (const fn of listeners) fn(); });
  return undefined;
}

export function labelWallIssues(build: Readonly<Build>, minWall: number): Issue[] {
  const out: Issue[] = [];
  for (const i of Object.values(build.instances)) {
    const part = build.parts[i.partId];
    if (!part) continue;
    // one warning per copy: the label that leaves the least behind it
    let least: { left: number; at: Vec3 } | undefined;
    for (const l of i.labels ?? []) {
      if (l.placement.raised) continue;
      const t = wallFor(part.meshId, l.placement.point, l.placement.normal);
      if (t === undefined || !Number.isFinite(t)) continue;
      const left = t - l.placement.depth;
      if (left < minWall && (!least || left < least.left)) least = { left, at: l.placement.point };
    }
    if (!least) continue;
    const m = i.transform, p = least.at;
    const world: Vec3 = [0, 1, 2].map((k) => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]) as Vec3;
    out.push({ id: `${i.id}:label-wall`, severity: 'warning', kind: 'label-wall', instanceId: i.id, partId: i.partId,
      location: { point: world }, title: 'Thin under label', detail: `${fmtLength(Math.max(0, least.left), 2)} left (min ${fmtLength(minWall, 1)})`, hint: ISSUE_HINTS['label-wall'] });
  }
  return out;
}
