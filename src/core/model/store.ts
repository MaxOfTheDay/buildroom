import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Build, Command, CommandContext, GeometryClient, Id, MachineProfile, StageId } from './types';
import { emptyBuild } from './build';
import { History, applyWithInverse } from '../commands/history';
import { getCommand } from '../commands/registry';
import { DEFAULT_MACHINE_ID, getMachine } from '../../machines';

export interface Job { id: number; label: string; fraction: number; message?: string; abort: AbortController }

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
  const abort = new AbortController();
  const job: Job = { id: ++jobSeq, label: cmd.label, fraction: 0, abort };
  const progress = (fraction: number, message?: string) => {
    job.fraction = fraction; job.message = message;
    scene.setState({ jobs: scene.getState().jobs.map((j) => (j.id === job.id ? { ...job } : j)) });
  };
  const ctx = context(abort.signal, progress);
  if (!cmd.isAvailable(ctx)) return false;
  const p = (params ?? cmd.defaultParams?.(ctx)) as P;
  scene.setState({ jobs: [...scene.getState().jobs, job], error: undefined });
  try {
    const forward = await cmd.apply(ctx, p);
    if (abort.signal.aborted || forward.length === 0) return false;
    // the queue makes every build change wait its turn, so the build is still the one apply saw
    if (scene.getState().build !== ctx.build) throw new Error('The build changed while it ran. Try again.');
    const { build, inverse } = applyWithInverse(scene.getState().build, forward);
    history.push({ commandId: cmd.id, label: cmd.label, forward, inverse });
    const sel = cmd.selectAfter?.(ctx, p, forward);
    setBuild(build, sel ? { selection: sel } : {});
    return true;
  } catch (e) {
    if (!abort.signal.aborted) scene.setState({ error: `${cmd.label} failed: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  } finally {
    scene.setState({ jobs: scene.getState().jobs.filter((j) => j.id !== job.id) });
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

export const select = (ids: Id[]) => scene.setState({ selection: ids });
export const setStage = (stage: StageId) => scene.setState({ stage });

/** Tests only: fresh store and history. */
export function resetScene() {
  history.entries = []; history.index = 0;
  scene.setState(initial(), true);
}
