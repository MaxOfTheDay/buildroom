/**
 * Keeps overlap and spacing issues up to date: after the build settles (debounced), the
 * geometry worker checks every copy against its neighbours. Superseded runs are dropped.
 */
import { settings } from '../settings';
import { fmtLength } from '../units';
import type { Build, Id, Issue } from '../model/types';
import { scene } from '../model/store';
import { geometryWorker, ensureInWorker } from '../../geometry/client';
import { getTechnology } from '../../tech';
import { getCommand } from '../commands/registry';
import { effectiveSpacing } from '../place/settings';
import type { PlacementPair } from '../../geometry/placement';
import { statsStore } from '../place/stats';
import { ISSUE_HINTS } from './copy';

const SLICE_MM = 1;

/** `issues` undefined: keep the previous result (a new check is on its way). */
export type PlacementListener = (issues: Issue[] | undefined, checking: boolean) => void;

let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;

/** Overlap and spacing issues. The fix and the reason come from the technology module, not from core. */
export function placementIssues(build: Readonly<Build>, pairs: PlacementPair[], spacing: number): Issue[] {
  const name = (iid: Id) => build.parts[build.instances[iid]?.partId]?.name ?? 'another part';
  const placement = getTechnology(build.technology)?.placement;
  const fixCommandId = placement?.autoPlaceCommandId;
  const fixLabel = fixCommandId ? getCommand(fixCommandId)?.label : undefined;
  const move = fixLabel ? `Move one of them, or use ${fixLabel}.` : 'Move one of them.';
  const spacingHint = `${placement?.spacingReason ?? ISSUE_HINTS.spacing} ${move}`;
  return pairs.filter((p) => build.instances[p.a] && build.instances[p.b]).map((p) => p.kind === 'collision'
    ? { id: `${p.a}:${p.b}:collision`, severity: 'error' as const, kind: 'collision', instanceId: p.a, others: [p.b], partId: build.instances[p.a].partId,
        location: { point: p.point }, title: 'Overlap', detail: `with ${name(p.b)}`, hint: `${ISSUE_HINTS.collision} ${move}`, fixCommandId }
    : { id: `${p.a}:${p.b}:spacing`, severity: 'warning' as const, kind: 'spacing', instanceId: p.a, others: [p.b], partId: build.instances[p.a].partId,
        location: { point: p.point }, title: 'Too close', detail: `${fmtLength(p.distance)} from ${name(p.b)} (min ${fmtLength(spacing)})`, hint: spacingHint, fixCommandId });
}

/** Check overlap, spacing and cross-sections a moment after each build change. Returns a stop function. */
/** The issue that stands in for an overlap/spacing check that could not run. */
export function placementFailed(e: unknown): Issue {
  const why = e instanceof Error ? e.message : String(e);
  return { id: 'placement:check-failed', severity: 'error', kind: 'placement-check-failed', location: {},
    title: 'Check failed', detail: `Overlap and spacing: ${why}`, hint: ISSUE_HINTS['placement-check-failed'] };
}

export function startPlacementChecks(onResult: PlacementListener): () => void {
  const schedule = () => {
    clearTimeout(timer);
    const gen = ++generation;
    onResult(undefined, true);
    timer = setTimeout(() => void check(gen), 250);
  };
  const check = async (gen: number) => {
    const { build, machine } = scene.getState();
    const tech = getTechnology(build.technology);
    const items = Object.values(build.instances).flatMap((i) => {
      const part = build.parts[i.partId];
      return part ? [{ id: i.id, meshId: part.meshId, matrix: Array.from(i.transform) }] : [];
    });
    const spacing = effectiveSpacing(machine, build.settings).value;
    try {
      if (!items.length) { statsStore.setState({ crossSection: undefined }); onResult([], false); return; }
      await ensureInWorker(new Set(items.map((i) => i.meshId)));
      const check = tech?.placement.checkSpacing && items.length > 1;
      const r = check ? await geometryWorker().checkPlacement(items, spacing) : undefined;
      if (gen !== generation) return;
      onResult(r ? placementIssues(build, r.pairs, spacing) : [], false);
      const cs = await geometryWorker().crossSections(items.map((it) => ({ ...it, group: build.instances[it.id].partId })), SLICE_MM);
      if (gen === generation) statsStore.setState({ crossSection: { ...cs, build } });
    } catch (e) {
      // never a silent pass: the build is not known to be free of overlaps, so release stays blocked
      if (gen === generation) { console.warn('placement check failed', e); onResult([placementFailed(e)], false); }
    }
  };
  let prev: unknown, prevMachine: unknown;
  const unsub = scene.subscribe((s) => { if (s.build === prev && s.machine === prevMachine) return; prev = s.build; prevMachine = s.machine; schedule(); });
  const unUnits = settings.subscribe((a, b) => { if (a.displayUnits !== b.displayUnits) schedule(); }); // messages quote lengths
  schedule();
  /** Stop: no more checks, and a check in flight drops its result. */
  return () => { unsub(); unUnits(); clearTimeout(timer); generation++; };
}
