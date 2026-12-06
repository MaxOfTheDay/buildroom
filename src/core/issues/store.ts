import { createStore } from 'zustand/vanilla';
import { settings } from '../settings';
import { useStore } from 'zustand';
import type { Id, Issue, MeshInspection } from '../model/types';
import { scene, run, onNewSession } from '../model/store';
import { meshes, geometryWorker } from '../../geometry/client';
import { isWorkerMesh } from '../../geometry/mesh-resources';
import { meshIssues, severityRank } from './mesh-issues';
import { queueThickness, rethreshold, dropThickness, setThicknessFilter } from './thickness';
import { getTechnology } from '../../tech';
import { startPlacementChecks } from './placement';
import { keepOutIssues } from './keep-out';
import { extentFor, onExtent, pendingExtents } from './extents';

/** How parts are drawn: shaded, see-through (wireframe, X-ray) or coloured by a check (issues, wall thickness). */
import type { DrawStyle, ColourId } from '../../viewport/view-modes';
export type { DrawStyle, ColourId };

export interface IssuesState {
  issues: Issue[];
  counts: { error: number; warning: number; info: number };
  pending: number;                 // inspections running
  measuring: number;               // wall-thickness runs in progress
  checkingPlacement: boolean;      // overlap/spacing check running
  focused?: Id;                    // issue id shown in the viewport
  /** How parts are drawn and what their colour means (view-mode registry: src/viewport/view-modes.ts). */
  draw: DrawStyle;
  colour: ColourId;
  minWall: number;                 // mm; mirror of build.settings.minWall for the panels and the legend
  version: number;                 // bumps when inspections change (viewport overlays listen)
}

const inspections = new Map<Id, MeshInspection>();
const requested = new Set<Id>();
/**
 * Checks that could not run, by mesh. A failed check is never a pass: it shows as an issue (and blocks release when
 * the check guards errors) until a later run succeeds. Inspection is retried on the next edit, wall thickness too.
 */
export type FailedCheck = { check: 'inspect' | 'thickness'; message: string };
const failures = new Map<Id, FailedCheck>();
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e ?? 'no result'));
export function setCheckFailed(meshId: Id, check: FailedCheck['check'], e: unknown) {
  console.warn(`${check} failed for ${meshId}`, e);
  failures.set(meshId, { check, message: reason(e) });
  recompute();
}
export function clearCheckFailed(meshId: Id, check: FailedCheck['check']) {
  if (failures.get(meshId)?.check === check) { failures.delete(meshId); recompute(); }
}
let placementFound: Issue[] = [];
/** The overlap/spacing check is running (extents being measured also count as checking placement). */
let placementRunning = false;

export const issuesStore = createStore<IssuesState>()(() => ({ issues: [], counts: { error: 0, warning: 0, info: 0 }, pending: 0, measuring: 0, checkingPlacement: false, draw: 'solid', colour: 'plain', minWall: 0.8, version: 0 }));
export const useIssues = <T>(sel: (s: IssuesState) => T): T => useStore(issuesStore, sel);
export const getInspection = (meshId: Id) => inspections.get(meshId);

/** True when a part of the current build uses this mesh (previews make meshes that are not). */
export const inBuild = (meshId: Id) => Object.values(scene.getState().build.parts).some((p) => p.meshId === meshId);

/**
 * Store a mesh's inspection (scale, cut and repair hand theirs over with the new mesh). Wall
 * thickness is measured only once the mesh is in the build, so previews do not keep the worker
 * pool (and the release gate) busy with meshes that may never be applied.
 */
export function setInspection(r: MeshInspection) {
  inspections.set(r.meshId, r);
  requested.add(r.meshId);
  if (inBuild(r.meshId)) queueThickness(r.meshId);
  recompute();
}
meshes.onRelease((id) => { inspections.delete(id); requested.delete(id); failures.delete(id); dropThickness(id); });

/** Thickness results arrive in chunks; merge them into the mesh's inspection. */
export function setThickness(meshId: Id, t: NonNullable<MeshInspection['thickness']>) {
  const r = inspections.get(meshId);
  if (!r) return;
  r.thickness = t;
  recompute();
}

function recompute() {
  const s = scene.getState();
  const tech = getTechnology(s.build.technology);
  const ctx = { info: (id: Id) => meshes.info(id), extent: extentFor };
  const placement = tech ? tech.validators.flatMap((v) => v(s.build, s.machine, ctx)) : [];
  placement.push(...keepOutIssues(s.build, s.machine, ctx.info, tech?.placement.autoPlaceCommandId, extentFor));
  // overlap/spacing results may lag one edit behind: drop the ones whose copies are gone
  placement.push(...placementFound.filter((i) => !i.instanceId // a check that could not run concerns the whole build
    || (s.build.instances[i.instanceId] && i.id.split(':').slice(0, 2).every((id) => s.build.instances[id]))));
  const issues = [...meshIssues(s.build, (id) => inspections.get(id), (id) => meshes.info(id), (id) => failures.get(id)), ...placement]
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  const counts = { error: 0, warning: 0, info: 0 };
  for (const i of issues) counts[i.severity]++;
  const st = issuesStore.getState();
  issuesStore.setState({ issues, counts, checkingPlacement: placementRunning || pendingExtents() > 0, version: st.version + 1, focused: issues.some((i) => i.id === st.focused) ? st.focused : undefined });
}

/** Inspect every mesh in the build that has not been inspected yet (worker meshes only). */
function ensureInspected() {
  const s = scene.getState();
  for (const p of Object.values(s.build.parts)) {
    const id = p.meshId;
    if (requested.has(id)) { if (inspections.has(id)) queueThickness(id); continue; } // inspected as a preview: measure now that it is used
    if (!isWorkerMesh(id)) continue;
    requested.add(id);
    issuesStore.setState({ pending: issuesStore.getState().pending + 1 });
    void geometryWorker().inspect(id).then((r) => {
      if (!r) throw new Error('the worker returned no result');
      inspections.set(id, r);
      clearCheckFailed(id, 'inspect');
      queueThickness(id);
    }).catch((e) => {
      requested.delete(id); // try again on the next change
      setCheckFailed(id, 'inspect', e);
    }).finally(() => {
      issuesStore.setState({ pending: issuesStore.getState().pending - 1 });
      recompute();
    });
  }
}

let started = false;
/** Follow the build: inspect new meshes, measure walls, check placement. Returns a stop function (React effect). */
export function startIssues(): () => void {
  if (started) return () => {};
  started = true;
  setThicknessFilter(inBuild);
  let prev: unknown;
  let prevMachine: unknown;
  const unsub = scene.subscribe((s) => {
    if (s.build === prev && s.machine === prevMachine) return;
    prev = s.build; prevMachine = s.machine;
    // the minimum wall is build data (undo, open, restore change it): re-threshold, never re-measure
    const minWall = s.build.settings.minWall;
    if (minWall !== issuesStore.getState().minWall) { issuesStore.setState({ minWall }); rethreshold([...inspections.keys()], minWall); }
    ensureInspected(); recompute();
  });
  settings.subscribe((a, b) => { if (a.displayUnits !== b.displayUnits) recompute(); }); // messages quote lengths
  ensureInspected();
  recompute();
  const unExtent = onExtent(recompute);
  const stopChecks = startPlacementChecks((found, checking) => {
    if (found) placementFound = found;
    placementRunning = checking;
    issuesStore.setState({ checkingPlacement: checking || pendingExtents() > 0 });
    if (found) recompute();
  });
  return () => { unsub(); unExtent(); stopChecks(); started = false; };
}
// a new session: overlap results and the focused issue belong to the old build
onNewSession(() => { placementFound = []; issuesStore.setState({ focused: undefined }); });

export const setDraw = (draw: DrawStyle) => issuesStore.setState({ draw });
export const setColour = (colour: ColourId) => issuesStore.setState({ colour });
/** Focusing an issue shows it: colour by issues unless a data view (issues, thickness) is already on. */
export const focusIssue = (id: Id | undefined) => issuesStore.setState((s) => ({ focused: id, colour: id && s.colour !== 'issues' && s.colour !== 'thickness' ? 'issues' : s.colour }));
/** Change the build's minimum wall (one undo step); the issues follow through the build subscription. */
export function setMinWall(minWall: number) {
  if (!(minWall > 0) || minWall === scene.getState().build.settings.minWall) return;
  void run('build.setSettings', { minWall });
}
