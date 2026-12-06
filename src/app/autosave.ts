/**
 * Autosave: keeps the current build in this browser (IndexedDB, written by the geometry worker through
 * `io/autosave-db.ts`) a moment after every change, and brings it back when the page opens again,
 * after a reload, a closed tab or a crash.
 *
 * Only one tab autosaves (Web Locks): a second tab would overwrite the first one's build and drop its
 * meshes. That tab starts empty and says so in the save state.
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Build, Id } from '../core/model/types';
import { scene, loadBuild, announce, run, commandsRunning, startJob } from '../core/model/store';
import { geometryWorker, ensureInWorker, addWorkerMesh } from '../geometry/client';
import { toManifest, fromManifest, type ProjectManifest } from '../io/project';
import { NEWER_DATA, type SavedBuild } from '../io/autosave-db';
import { askPersistQuietly, checkStorage } from './storage';
import type { ProjectMesh } from '../geometry/worker';
import { knownMachineId } from '../machines';

export type AutosaveStatus = 'starting' | 'saving' | 'saved' | 'error' | 'other-tab' | 'off';
export interface AutosaveState { status: AutosaveStatus; savedAt?: number; message?: string }
export const autosaveStore = createStore<AutosaveState>(() => ({ status: 'starting' }));
export const useAutosave = <T>(sel: (s: AutosaveState) => T): T => useStore(autosaveStore, sel);

export interface AutosaveBackend {
  save(s: SavedBuild): Promise<unknown>;
  load(): Promise<{ saved: SavedBuild; meshes: ProjectMesh[]; missing: Id[] } | undefined>;
}
const workerBackend: AutosaveBackend = {
  async save(s) { await ensureInWorker(s.meshIds); return geometryWorker().autosave(s); },
  load: () => geometryWorker().loadAutosave(),
};

/** The saved build as the scene model: parts whose mesh was not stored are left out (and counted). */
export function restoredBuild(saved: SavedBuild, available: Set<Id>): { build: Build; lost: number } {
  const keep = saved.manifest.build.parts.filter((p) => available.has(saved.meshIds[p.mesh]));
  const ids = new Set(keep.map((p) => p.id));
  const manifest = { ...saved.manifest, meshes: [], build: { ...saved.manifest.build, parts: keep, instances: saved.manifest.build.instances.filter((i) => ids.has(i.partId)) } } as ProjectManifest;
  const build = fromManifest(manifest, saved.meshIds);
  build.machineId = knownMachineId(build.machineId);
  return { build, lost: saved.manifest.build.parts.length - keep.length };
}

const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Bring back the autosaved build, if there is one with parts. */
export async function restore(backend: AutosaveBackend): Promise<boolean> {
  const before = scene.getState().build;
  // a job, so a slow restore shows in the job strip (after 200 ms, like any job) and Cancel starts empty instead
  const job = startJob('Restoring the last build');
  let r: Awaited<ReturnType<AutosaveBackend['load']>>;
  try { r = await backend.load(); } finally { job.end(); }
  // cancelled, or the user started working while it loaded (a change, or a command such as an import still running): keep their build (unused restored meshes are freed by mesh-gc)
  if (job.signal.aborted || scene.getState().build !== before || commandsRunning()) return false;
  if (!r || r.saved.manifest.build.parts.length === 0) {
    // an empty saved build still keeps its name and machine
    if (r && r.saved.manifest.build.machineId) await loadBuild(restoredBuild(r.saved, new Set()).build);
    return false;
  }
  for (const m of r.meshes) addWorkerMesh(m);
  const { build, lost } = restoredBuild(r.saved, new Set(r.meshes.map((m) => m.meshId)));
  await loadBuild(build);
  announce(`Restored ${build.name}, saved ${timeOf(r.saved.savedAt)}${lost ? `. ${lost} part${lost === 1 ? '' : 's'} could not be restored` : ''}`,
    { action: { label: 'Start new', run: () => void run('build.new') } });
  return true;
}

/**
 * Restore, then save after every change (debounced; one save at a time, the newest build wins).
 * Returns a stop function. `lock` false skips the one-tab lock (tests).
 */
export function startAutosave({ backend = workerBackend, delayMs = 800, lock = true }: { backend?: AutosaveBackend; delayMs?: number; lock?: boolean } = {}): () => void {
  let stopped = false;
  let unsub = () => {};
  let releaseLock = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  const begin = async () => {
    try {
      await restore(backend);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      autosaveStore.setState({ status: 'error', message: msg === NEWER_DATA ? msg : `Could not restore the last build: ${msg}` });
    }
    if (stopped) return;
    let saving = false, again = false;
    let last: Build | undefined = scene.getState().build;
    if (autosaveStore.getState().status !== 'error') autosaveStore.setState({ status: 'saved', savedAt: Date.now(), message: undefined });
    const save = async () => {
      if (saving) { again = true; return; }
      const build = scene.getState().build;
      if (build === last) return;
      saving = true;
      autosaveStore.setState({ status: 'saving' });
      try {
        const { manifest, meshIds } = toManifest(build);
        await backend.save({ manifest, meshIds, savedAt: Date.now() }); // settings travel inside the build
        last = build;
        // a change made while this one was written is still waiting for its own save: not saved yet (the page would
        // close without asking, losing it)
        if (scene.getState().build === build) autosaveStore.setState({ status: 'saved', savedAt: Date.now(), message: undefined });
        void checkStorage();
      } catch (e) {
        const quota = e instanceof DOMException && e.name === 'QuotaExceededError';
        const msg = e instanceof Error ? e.message : String(e);
        autosaveStore.setState({ status: 'error', message: quota ? 'The browser has no room left to keep this build. Save it as a file.' : msg === NEWER_DATA ? msg : `Autosave failed: ${msg}` });
      } finally {
        saving = false;
        if (again && !stopped) { again = false; void save(); }
      }
    };
    const changed = () => {
      autosaveStore.setState({ status: 'saving' }); // shows at once; the write follows when edits pause
      clearTimeout(timer);
      timer = setTimeout(() => void save(), delayMs);
    };
    const unBuild = scene.subscribe((s, prev) => { if (s.build !== prev.build) changed(); });
    unsub = unBuild;
    // ask the browser not to evict the build under storage pressure, where that never prompts (storage.ts)
    askPersistQuietly();
    void checkStorage(true);
  };

  if (lock && typeof navigator !== 'undefined' && navigator.locks) {
    void navigator.locks.request('buildroom-autosave', { ifAvailable: true }, (l) => {
      if (!l || stopped) { if (!stopped) autosaveStore.setState({ status: 'other-tab', message: 'Buildroom is open in another window, which keeps its build. Save this one as a file.' }); return undefined; }
      void begin();
      return new Promise<void>((res) => { releaseLock = res; }); // held while this tab is open
    });
  } else void begin();

  return () => { stopped = true; unsub(); clearTimeout(timer); releaseLock(); };
}

/** Resolves once autosave has restored the last build or decided there is none (at once when this window does not autosave). */
export function whenRestored(): Promise<void> {
  return new Promise((resolve) => {
    if (autosaveStore.getState().status !== 'starting') { resolve(); return; }
    const stop = autosaveStore.subscribe((s) => { if (s.status !== 'starting') { stop(); resolve(); } });
  });
}

/** Autosave has the latest build (nothing pending): leaving the page loses nothing. */
export const autosaveCurrent = () => autosaveStore.getState().status === 'saved';
