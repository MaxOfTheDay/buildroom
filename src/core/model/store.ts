import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Build, Command, CommandContext, GeometryClient, Id, MachineProfile, Patch, PreviewItem, StageId } from './types';
import { emptyBuild } from './build';
import { History, applyWithInverse, orderToKeep } from '../commands/history';
import { getCommand } from '../commands/registry';
import { diffBuilds } from './diff';
import { getMachine, startMachineId } from '../../machines';
import { settings } from '../settings';

export interface Job { id: number; label: string; fraction: number; message?: string; abort: AbortController; started: number }

export interface SceneState {
  build: Build;
  machine: MachineProfile;          // resolved from build.machineId
  selection: Id[];                  // instance ids (UI state, not undoable)
  stage: StageId;
  historyLabels: { label: string; undone: boolean; commandId: string }[];
  canUndo: boolean;
  /** The build came from a file or autosave: its history starts there (undo can't go back further). */
  opened?: boolean;
  canRedo: boolean;
  jobs: Job[];
  error?: string;
  /** The last announced command result (toast with Undo, brief highlight). `entry` = history length right after it. */
  result?: { id: number; text: string; entry: number; instances: Id[]; action?: { label: string; run(): void }; undoable?: false; tone?: 'info' };
  /** A command preview on screen, waiting for Apply or Cancel. */
  preview?: { commandId: string; label: string; loading: boolean; message?: string; items?: PreviewItem[] };
}

const history = new History();
import { meshes } from '../../geometry/client';
const geometry: GeometryClient = meshes;

const initial = (): SceneState => {
  const machine = getMachine(startMachineId(settings.getState().defaultMachineId));
  return { build: emptyBuild(machine.id, machine.technology), machine, selection: [], stage: 'inspect', historyLabels: [], canUndo: false, canRedo: false, jobs: [] };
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
    historyLabels: history.entries.map((e, i) => ({ label: e.label, undone: i >= history.index, commandId: e.commandId })),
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
  const started = Date.now();
  const ctx = context(job.signal, job.progress);
  const p = (params ?? cmd.defaultParams?.(ctx)) as P;
  scene.setState({ error: undefined });
  try {
    const forward = await cmd.apply(ctx, p);
    if (job.signal.aborted || forward.length === 0) return false;
    // the queue makes every build change wait its turn, so the build is still the one apply saw
    if (scene.getState().build !== ctx.build) throw new Error('The build changed while it ran. Try again.');
    const before = scene.getState().build;
    const { build, inverse } = applyWithInverse(before, forward);
    record(cmd, p, before, build, forward, inverse);
    const sel = cmd.selectAfter?.(ctx, p, forward);
    const extra: Partial<SceneState> = sel ? { selection: sel } : {};
    if (cmd.announce || Date.now() - started > ANNOUNCE_AFTER_MS) {
      const d = diffBuilds(before, build);
      const text = cmd.result?.(p, before, build) ?? history.entries[history.index - 1].label;
      extra.result = { id: ++resultSeq, text, entry: history.index, instances: [...d.added, ...d.changed] };
    }
    setBuild(build, extra);
    return true;
  } catch (e) {
    if (!job.signal.aborted) scene.setState({ error: `${cmd.label} failed: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  } finally {
    job.end();
  }
}

/** Commands that ran longer than this confirm their result even without `announce`. */
const ANNOUNCE_AFTER_MS = 1000;
let resultSeq = 0;

/** Push a history entry, or merge it into the newest one (Command.mergeKey, e.g. repeated stepper clicks). */
function record<P>(cmd: Command<P>, p: P, before: Build, after: Build, forward: Patch[], inverse: Patch[]) {
  const mk = cmd.mergeKey?.(p);
  const key = mk === undefined ? undefined : `${cmd.id}:${mk}`;
  const now = Date.now();
  const top = key ? history.mergeable(key, now) : undefined;
  if (top?.merge) {
    top.forward = [...top.forward, ...forward];
    top.inverse = [...inverse, ...top.inverse];
    top.order ??= orderToKeep(top.merge.before, top.inverse);
    top.merge.at = now;
    top.label = cmd.describe?.(p, top.merge.before, after) ?? cmd.label;
    return;
  }
  history.push({ commandId: cmd.id, label: cmd.describe?.(p, before, after) ?? cmd.label, forward, inverse, merge: key ? { key, at: now, before } : undefined, order: orderToKeep(before, inverse) });
}

/** Undo the announced result from its toast, only while it is still the newest step. */
export function undoResult(id: number) {
  const r = scene.getState().result;
  if (r?.id === id && history.index === r.entry && history.index === history.entries.length) undo();
  scene.setState({ result: undefined });
}

/**
 * Undo: a toast about the step it took back goes (its Undo would act on something else), and when the step took the
 * selected copies away (a cut, a remove) the copies it brings back are selected again.
 */
const undoNow = () => {
  const entry = history.entries[history.index - 1];
  const b = history.undo(scene.getState().build);
  if (!b) return;
  const r = scene.getState().result;
  const extra: Partial<SceneState> = r && r.entry > history.index ? { result: undefined } : {};
  const kept = scene.getState().selection.filter((id) => b.instances[id]);
  if (!kept.length && entry) {
    const back = entry.inverse.filter((p) => p.path[0] === 'instances' && p.path.length === 2 && (p.op === 'add' || p.op === 'replace')).map((p) => String(p.path[1])).filter((id) => b.instances[id]);
    if (back.length && back.length <= 500) extra.selection = back;
  }
  setBuild(b, extra);
};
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
/**
 * Validate is part of Export (readiness checks above the downloads), and the machine is a setting (top-bar picker,
 * Machine details), not a stage: old names land where that work now lives.
 */
export const setStage = (stage: StageId) => { if (stage === 'machine') return; scene.setState({ stage: stage === 'validate' ? 'export' : stage }); };

const sessionListeners = new Set<() => void>();
/**
 * Called when a new session starts (loadBuild: the autosave restore; resetScene in tests), before the
 * new build is set. State tied to the old build that is not keyed by mesh (open previews, the focused
 * issue, lagging check results) resets here; mesh-keyed caches follow meshes.onRelease via mesh-gc.
 */
export function onNewSession(fn: () => void) { sessionListeners.add(fn); return () => { sessionListeners.delete(fn); }; }
let sessionSeq = 0;
/** Bumps on every new session; async work started in an older one can compare and drop its result. */
export const sessionId = () => sessionSeq;
function newSession() {
  sessionSeq++;
  history.entries = []; history.index = 0;
  for (const fn of sessionListeners) fn();
}

/**
 * Start a new session from a build that is not a change: the autosaved build at startup. No history
 * entry (there is nothing to undo back to); history, selection, preview and result start empty.
 * Waits behind running commands like undo, so a command never finishes onto the wrong build.
 */
export function loadBuild(build: Build, extra: Partial<SceneState> = {}): Promise<void> {
  const swap = () => { newSession(); setBuild(build, { selection: [], result: undefined, error: undefined, opened: Object.keys(build.parts).length > 0, ...extra }); };
  if (!running) { swap(); return Promise.resolve(); }
  const done = queue.then(swap);
  queue = done;
  return done;
}
/** Show a confirmation in the result toast that is not a command (restore, save). */
/** A message in the result toast with no undo; `tone: 'info'` for a note rather than a finished change. */
export function announce(text: string, opts: { action?: { label: string; run(): void }; tone?: 'info' } = {}) {
  scene.setState({ result: { id: ++resultSeq, text, entry: -1, instances: [], undoable: false, action: opts.action, tone: opts.tone } });
}

/** Tests only: fresh store and history. */
export function resetScene() {
  newSession();
  scene.setState(initial(), true);
}
