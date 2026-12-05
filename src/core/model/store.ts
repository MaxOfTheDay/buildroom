import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Build, Command, CommandContext, GeometryClient, Id, MachineProfile, StageId } from './types';
import { emptyBuild } from './build';
import { History, applyWithInverse } from '../commands/history';
import { getCommand } from '../commands/registry';
import { DEFAULT_MACHINE_ID, getMachine } from '../../machines';

export interface Job { id: number; label: string; fraction: number; message?: string; abort: AbortController; started: number }

export interface SceneState {
  build: Build;
  machine: MachineProfile;          // resolved from build.machineId
  selection: Id[];                  // instance ids (UI state, not undoable)
  stage: StageId;
  historyLabels: { label: string; undone: boolean }[];
  canUndo: boolean;
  canRedo: boolean;
  jobs: Job[];
  error?: string;
  /** A command preview on screen, waiting for Apply or Cancel. */
  preview?: { commandId: string; label: string; loading: boolean; message?: string };
}

const history = new History();
import { meshes } from '../../geometry/client';
let geometry: GeometryClient = meshes;
export const setGeometryClient = (g: GeometryClient) => { geometry = g; };
export const getGeometryClient = () => geometry;

const initial = (): SceneState => {
  const machine = getMachine(DEFAULT_MACHINE_ID);
  return { build: emptyBuild(machine.id, machine.technology), machine, selection: [], stage: 'import', historyLabels: [], canUndo: false, canRedo: false, jobs: [] };
};

/** The scene store. Only the command runner and undo/redo change `build`. */
export const scene = createStore<SceneState>()(initial);
export const useScene = <T>(sel: (s: SceneState) => T): T => useStore(scene, sel);

function setBuild(build: Build, extra: Partial<SceneState> = {}) {
  const machine = build.machineId === scene.getState().machine.id ? scene.getState().machine : getMachine(build.machineId);
  const selection = (extra.selection ?? scene.getState().selection).filter((id) => build.instances[id]);
  scene.setState({
    build, machine, selection, ...extra,
    canUndo: history.canUndo, canRedo: history.canRedo,
    historyLabels: history.entries.map((e, i) => ({ label: e.label, undone: i >= history.index })),
  });
}

let jobSeq = 0;
/**
 * Show a long-running piece of work in the job strip, with progress and Cancel (CLAUDE.md §1.1).
 * Commands get one from run(); other work (export) calls it directly and must call end().
 */
export function startJob(label: string): { signal: AbortSignal; progress(fraction: number, message?: string): void; end(): void } {
  const abort = new AbortController();
  const job: Job = { id: ++jobSeq, label, fraction: 0, abort, started: Date.now() };
  scene.setState({ jobs: [...scene.getState().jobs, job] });
  return {
    signal: abort.signal,
    progress(fraction, message) {
      job.fraction = fraction; job.message = message;
      if (scene.getState().jobs.some((j) => j.id === job.id)) scene.setState({ jobs: scene.getState().jobs.map((j) => (j.id === job.id ? { ...job } : j)) });
    },
    end() { scene.setState({ jobs: scene.getState().jobs.filter((j) => j.id !== job.id) }); },
  };
}
export function context(signal = new AbortController().signal, onProgress?: (f: number, m?: string) => void): CommandContext {
  const s = scene.getState();
  return { build: s.build, selection: s.selection, machine: s.machine, geometry, signal, progress: onProgress ?? (() => {}) };
}

/** Run a registered command: apply → patches → history entry. Returns false when unavailable or cancelled. */
export function run<P>(cmdOrId: Command<P> | string, params?: P): Promise<boolean> {
  // commands run one after another, so each one sees the build its predecessor left
  running++;
  const next = queue.then(() => runNow(cmdOrId, params)).finally(() => { running--; });
  queue = next.catch(() => false);
  return next;
}
let queue: Promise<unknown> = Promise.resolve();
/** Commands queued or running. Undo and redo wait behind them (see undo()). */
let running = 0;

async function runNow<P>(cmdOrId: Command<P> | string, params?: P): Promise<boolean> {
  const cmd = typeof cmdOrId === 'string' ? getCommand(cmdOrId) : cmdOrId;
  if (!cmd) throw new Error(`Unknown command ${String(cmdOrId)}`);
  if (!cmd.isAvailable(context())) return false;
  const job = startJob(cmd.label);
  const ctx = context(job.signal, job.progress);
  const p = (params ?? cmd.defaultParams?.(ctx)) as P;
  scene.setState({ error: undefined });
  try {
    const forward = await cmd.apply(ctx, p);
    if (job.signal.aborted || forward.length === 0) return false;
    // the queue makes every build change wait its turn, so the build is still the one apply saw
    if (scene.getState().build !== ctx.build) throw new Error('The build changed while it ran. Try again.');
    const { build, inverse } = applyWithInverse(scene.getState().build, forward);
    history.push({ commandId: cmd.id, label: cmd.label, forward, inverse });
    const sel = cmd.selectAfter?.(ctx, p, forward);
    setBuild(build, sel ? { selection: sel } : {});
    return true;
  } catch (e) {
    if (!job.signal.aborted) scene.setState({ error: `${cmd.label} failed: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  } finally {
    job.end();
  }
}

const undoNow = () => { const b = history.undo(scene.getState().build); if (b) setBuild(b); };
const redoNow = () => { const b = history.redo(scene.getState().build); if (b) setBuild(b); };
/**
 * Undo and redo take their turn behind queued commands, so a command never applies patches
 * computed against a build that an undo changed underneath it. Immediate when nothing runs.
 */
export function undo() { if (running) queue = queue.then(undoNow); else undoNow(); }
export function redo() { if (running) queue = queue.then(redoNow); else redoNow(); }

/** True while a command is queued or running (its new meshes are not in the build yet). */
export const commandsRunning = () => running > 0;
/** Every value in the history's patches (forward and inverse), for finding meshes undo or redo may bring back. */
export const historyPatches = () => history.entries.flatMap((e) => [e.forward, e.inverse]);

/** Cancel a job from the job strip; it shows as cancelling until its work returns. */
export function cancelJob(id: number) {
  const j = scene.getState().jobs.find((x) => x.id === id);
  if (!j || j.abort.signal.aborted) return;
  j.abort.abort();
  scene.setState({ jobs: scene.getState().jobs.map((x) => (x.id === id ? { ...x, message: 'Cancelling…' } : x)) });
}
/** Undo or redo until `done` entries are applied (the history menu's "go back to this step"); queued like undo. */
const goNow = (done: number) => {
  const target = Math.max(0, Math.min(done, history.entries.length));
  while (history.index > target) undoNow();
  while (history.index < target) redoNow();
};
export function goToHistory(done: number) { if (running) queue = queue.then(() => goNow(done)); else goNow(done); }

export const select = (ids: Id[]) => scene.setState({ selection: ids });
export const setStage = (stage: StageId) => scene.setState({ stage });

/** Tests only: fresh store and history. */
export function resetScene() {
  history.entries = []; history.index = 0;
  scene.setState(initial(), true);
}
