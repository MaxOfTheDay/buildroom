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
import { scene, loadBuild, announce, run } from '../core/model/store';
import { geometryWorker, ensureInWorker, meshes } from '../geometry/client';
import { toManifest, fromManifest, type ProjectManifest } from '../io/project';
import type { SavedBuild } from '../io/autosave-db';
import type { ProjectMesh } from '../geometry/worker';
import { MACHINES } from '../machines';
import { applySettings, currentSettings, onSettingsChange } from './build-settings';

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
  if (!MACHINES.some((m) => m.id === build.machineId)) build.machineId = 'generic-sls';
  return { build, lost: saved.manifest.build.parts.length - keep.length };
}

const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Bring back the autosaved build, if there is one with parts. */
export async function restore(backend: AutosaveBackend): Promise<boolean> {
  const before = scene.getState().build;
  const r = await backend.load();
  // the user started working while it loaded: keep their build (unused restored meshes are freed by mesh-gc)
  if (scene.getState().build !== before) return false;
  if (!r || r.saved.manifest.build.parts.length === 0) {
    // an empty saved build still keeps its name and machine
    if (r && r.saved.manifest.build.machineId) { loadBuild(restoredBuild(r.saved, new Set()).build); applySettings(r.saved.manifest.settings); }
    return false;
  }
  for (const m of r.meshes) meshes.add(m.meshId, m.positions, m.lods, m.bounds);
  const { build, lost } = restoredBuild(r.saved, new Set(r.meshes.map((m) => m.meshId)));
  loadBuild(build);
  applySettings(r.saved.manifest.settings);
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
      autosaveStore.setState({ status: 'error', message: `Could not restore the last build: ${e instanceof Error ? e.message : String(e)}` });
    }
    if (stopped) return;
    let saving = false, again = false, settingsChanged = false;
    let last: Build | undefined = scene.getState().build;
    if (autosaveStore.getState().status !== 'error') autosaveStore.setState({ status: 'saved', savedAt: Date.now(), message: undefined });
    const save = async () => {
      if (saving) { again = true; return; }
      const build = scene.getState().build;
      if (build === last && !settingsChanged) return;
      settingsChanged = false;
      saving = true;
      autosaveStore.setState({ status: 'saving' });
      try {
        const { manifest, meshIds } = toManifest(build);
        await backend.save({ manifest: { ...manifest, settings: currentSettings() }, meshIds, savedAt: Date.now() });
        last = build;
        autosaveStore.setState({ status: 'saved', savedAt: Date.now(), message: undefined });
      } catch (e) {
        const quota = e instanceof DOMException && e.name === 'QuotaExceededError';
        autosaveStore.setState({ status: 'error', message: quota ? 'The browser has no room left to keep this build. Save it as a file.' : `Autosave failed: ${e instanceof Error ? e.message : String(e)}` });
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
    const unSettings = onSettingsChange(() => { settingsChanged = true; changed(); });
    unsub = () => { unBuild(); unSettings(); };
    // ask the browser not to evict the build under storage pressure (granted silently or not at all)
    void navigator.storage?.persist?.().catch(() => false);
  };

  if (lock && typeof navigator !== 'undefined' && navigator.locks) {
    void navigator.locks.request('buildroom-autosave', { ifAvailable: true }, (l) => {
      if (!l || stopped) { if (!stopped) autosaveStore.setState({ status: 'other-tab', message: 'Buildroom is open in another tab, which keeps its build. Save this one as a file.' }); return undefined; }
      void begin();
      return new Promise<void>((res) => { releaseLock = res; }); // held while this tab is open
    });
  } else void begin();

  return () => { stopped = true; unsub(); clearTimeout(timer); releaseLock(); };
}

/** Autosave has the latest build (nothing pending): leaving the page loses nothing. */
export const autosaveCurrent = () => autosaveStore.getState().status === 'saved';
