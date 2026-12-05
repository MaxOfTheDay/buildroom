/**
 * Keeps overlap and spacing issues up to date: after the build settles (debounced), the
 * geometry worker checks every copy against its neighbours. Superseded runs are dropped.
 */
import type { Build, Id, Issue } from '../model/types';
import { scene } from '../model/store';
import { geometryWorker, ensureInWorker } from '../../geometry/client';
import { getTechnology } from '../../tech';
import { effectiveSpacing, placeSettings } from '../place/settings';
import type { PlacementPair } from '../../geometry/placement';

/** `issues` undefined: keep the previous result (a new check is on its way). */
export type PlacementListener = (issues: Issue[] | undefined, checking: boolean) => void;

let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;

export function placementIssues(build: Readonly<Build>, pairs: PlacementPair[], spacing: number): Issue[] {
  const name = (iid: Id) => build.parts[build.instances[iid]?.partId]?.name ?? 'another part';
  return pairs.filter((p) => build.instances[p.a] && build.instances[p.b]).map((p) => p.kind === 'collision'
    ? { id: `${p.a}:${p.b}:collision`, severity: 'error' as const, kind: 'collision', instanceId: p.a, partId: build.instances[p.a].partId,
        location: { point: p.point }, message: `Overlaps ${name(p.b)}. Move one of them or run auto-nest.`, fixCommandId: 'build.autoNest' }
    : { id: `${p.a}:${p.b}:spacing`, severity: 'warning' as const, kind: 'spacing', instanceId: p.a, partId: build.instances[p.a].partId,
        location: { point: p.point }, message: `${p.distance.toFixed(1)} mm from ${name(p.b)}, closer than the ${spacing} mm minimum spacing. Parts this close can fuse.`, fixCommandId: 'build.autoNest' });
}

export function startPlacementChecks(onResult: PlacementListener) {
  const schedule = () => {
    clearTimeout(timer);
    const gen = ++generation;
    onResult(undefined, true);
    timer = setTimeout(() => void check(gen), 250);
  };
  const check = async (gen: number) => {
    const { build, machine } = scene.getState();
    const tech = getTechnology(build.technology);
    if (!tech?.placement.checkSpacing || Object.keys(build.instances).length < 2) { onResult([], false); return; }
    const items = Object.values(build.instances).flatMap((i) => {
      const part = build.parts[i.partId];
      return part ? [{ id: i.id, meshId: part.meshId, matrix: Array.from(i.transform) }] : [];
    });
    const spacing = effectiveSpacing(machine).value;
    try {
      await ensureInWorker(new Set(items.map((i) => i.meshId)));
      const r = await geometryWorker().checkPlacement(items, spacing);
      if (gen !== generation) return;
      onResult(placementIssues(build, r.pairs, spacing), false);
    } catch (e) {
      if (gen === generation) { console.warn('placement check failed', e); onResult([], false); }
    }
  };
  let prev: unknown, prevMachine: unknown;
  scene.subscribe((s) => { if (s.build === prev && s.machine === prevMachine) return; prev = s.build; prevMachine = s.machine; schedule(); });
  placeSettings.subscribe(schedule);
  schedule();
}
