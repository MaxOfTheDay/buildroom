/**
 * New versions: notice when a newer deploy is live, and reload only when the user asks, after the build is safe.
 *
 * The build writes `version.json` next to index.html (vite.config.ts) with the same stamp the app carries in
 * BUILD_INFO. Open windows fetch it on start, when they come back to the front (at most every 15 minutes) and
 * hourly. A lazy file that the newest deploy removed (GitHub Pages keeps only the latest build) also means a
 * newer version is live, so a failed lazy load shows the same notice instead of only an error.
 *
 * Nothing reloads by itself: `reloadNow()` waits for running commands, drags and autosave, and refuses while the
 * build would be lost (another window keeps the autosave, or autosave failed) unless the user chose "Reload anyway".
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { BUILD_INFO } from './about';
import { scene, commandsRunning } from '../core/model/store';
import { autosaveStore, type AutosaveStatus } from './autosave';
import { fetchNewWorker, reloadOntoNewVersion, startServiceWorker } from './sw';

export interface DeployStamp { commit: string; built: string }

export interface UpdateState {
  /** a newer version is live */
  available: boolean;
  /** found because a file of this version could not be loaded any more */
  stale: boolean;
  /** what Reload is doing now, in words for its button (waiting for the build to be safe, then fetching the version); undefined when idle */
  reloading?: string;
  /** why the last Reload stopped without reloading (still busy after the wait limit) */
  stopped?: string;
  /** the notice's popover is open (also opened from the palette and the Settings menu) */
  open: boolean;
}
export const updateStore = createStore<UpdateState>(() => ({ available: false, stale: false, open: false }));
export const setUpdateOpen = (open: boolean) => updateStore.setState({ open });
export const useUpdate = <T>(sel: (s: UpdateState) => T): T => useStore(updateStore, sel);

/** Is the deployed stamp a different build from ours? Commits decide; a rebuild of the same commit is not news. */
export function isNewer(current: DeployStamp, live: DeployStamp): boolean {
  if (current.commit && live.commit) return current.commit !== live.commit;
  return !!live.built && live.built !== current.built;
}

const parseStamp = (v: unknown): DeployStamp | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  return typeof o.commit === 'string' && typeof o.built === 'string' ? { commit: o.commit, built: o.built } : undefined;
};

/** A deploy is shown once it is this old: merges often come in bursts, and each would otherwise be its own notice. */
export const SETTLE_MS = 10 * 60_000;
/** ...but a window that has known of a newer version this long shows it even while deploys keep coming. */
export const MAX_DEFER_MS = 30 * 60_000;

/**
 * How long to keep quiet about a newer live version: until its build is SETTLE_MS old, or until this window has
 * known of some newer version for MAX_DEFER_MS, whichever comes first. 0 = show it now. A clock behind the
 * server's never makes one check wait longer than SETTLE_MS, and MAX_DEFER_MS caps it overall.
 */
export function quietFor(live: DeployStamp, firstSeen: number, now: number, settleMs = SETTLE_MS): number {
  const built = Date.parse(live.built);
  const untilSettled = Number.isFinite(built) ? Math.min(built + settleMs - now, settleMs) : 0;
  const untilDeferLimit = firstSeen + MAX_DEFER_MS - now;
  return Math.max(0, Math.min(untilSettled, untilDeferLimit));
}

let firstNewerSeen = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Ask the server which version is live. Offline, a missing file or a bad answer count as "nothing new". A newer
 * version that is still settling (a burst of deploys) is checked again when it has settled, and only then shown.
 */
export async function checkForUpdate(fetchFn: typeof fetch = fetch, { settleMs = SETTLE_MS } = {}): Promise<boolean> {
  try {
    const r = await fetchFn(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return false;
    const live = parseStamp(await r.json());
    if (!live || !isNewer(BUILD_INFO, live)) return false;
    const now = Date.now();
    firstNewerSeen ||= now;
    const wait = quietFor(live, firstNewerSeen, now, settleMs);
    if (wait > 0) {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => void checkForUpdate(fetchFn, { settleMs }), wait + 1000);
      return false;
    }
    clearTimeout(settleTimer);
    updateStore.setState({ available: true });
    fetchNewWorker(); // let the offline copy download the new version in the background
    return true;
  } catch {
    return false;
  }
}

export interface ReloadContext { commandsRunning: boolean; dragging: boolean; autosave: AutosaveStatus; hasParts: boolean }

/**
 * Why the app may not reload yet. `wait`: it will be safe in a moment (a step, a drag or a save is still running).
 * `save`: the build would be lost, so the user saves it as a file or chooses to reload anyway.
 */
export function reloadBlocker(c: ReloadContext): { kind: 'wait' | 'save'; reason: string } | undefined {
  if (c.commandsRunning) return { kind: 'wait', reason: 'Waiting for the running step to finish' };
  if (c.dragging) return { kind: 'wait', reason: 'Waiting for the drag to end' };
  if (c.autosave === 'saving' || c.autosave === 'starting') return { kind: 'wait', reason: 'Saving the build first' };
  if (!c.hasParts) return undefined;
  if (c.autosave === 'other-tab') return { kind: 'save', reason: 'Another Buildroom window keeps its build, not this one. Save this build as a file first.' };
  if (c.autosave === 'error') return { kind: 'save', reason: 'Autosave failed, so this build would be lost. Save it as a file first.' };
  if (c.autosave === 'off') return { kind: 'save', reason: 'This window does not autosave. Save the build as a file first.' };
  return undefined;
}

const reloadContext = (): ReloadContext => ({
  commandsRunning: commandsRunning(),
  dragging: document.documentElement.classList.contains('dragging'),
  autosave: autosaveStore.getState().status,
  hasParts: Object.keys(scene.getState().build.instances).length > 0,
});

/** What stops a reload right now (for the notice). */
export const currentBlocker = () => reloadBlocker(reloadContext());

const WAIT_LIMIT_MS = 15_000;

/** The words on Reload's button for each step of the switch. */
export const SWITCH_WORDS = { download: 'Getting the new version…', switch: 'Starting the new version…' } as const;

/**
 * Reload onto the new version once nothing is running and autosave has the build. Returns false if it stopped
 * because the build would be lost (the notice then offers Save and "Reload anyway"), or because something was
 * still busy after the wait limit (the notice says what, and Reload can be pressed again).
 */
export async function reloadNow({ anyway = false } = {}): Promise<boolean> {
  if (updateStore.getState().reloading) return false;
  updateStore.setState({ stopped: undefined });
  const until = Date.now() + WAIT_LIMIT_MS;
  for (;;) {
    const b = currentBlocker();
    if (!b || (anyway && b.kind === 'save')) break;
    if (b.kind === 'save') { updateStore.setState({ reloading: undefined }); return false; }
    if (Date.now() > until) { updateStore.setState({ reloading: undefined, stopped: `${b.reason}. Try again in a moment.` }); return false; }
    updateStore.setState({ reloading: `${b.reason}…` });
    await new Promise((r) => setTimeout(r, 100));
  }
  await reloadOntoNewVersion((step) => updateStore.setState({ reloading: SWITCH_WORDS[step] }));
  return true;
}

const FOCUS_GAP_MS = 15 * 60_000;
const HOURLY_MS = 60 * 60_000;
const FIRST_CHECK_MS = 10_000;

/** Start watching for new versions; returns a stop function. Off under `npm run dev` (no version.json there). */
export function startUpdateChecks(): () => void {
  if (import.meta.env.DEV || !BUILD_INFO.commit) return () => {};
  // the offline copy found and installed a new version by itself (browsers check on start and every day):
  // shown by the same rule as a version.json answer, so a burst of deploys stays one notice
  startServiceWorker(() => void checkForUpdate());
  let last = 0;
  const check = (force = false) => {
    if (updateStore.getState().available) return;
    if (!force && Date.now() - last < FOCUS_GAP_MS) return;
    last = Date.now();
    void checkForUpdate();
  };
  const first = setTimeout(() => check(true), FIRST_CHECK_MS);
  const hourly = setInterval(() => check(true), HOURLY_MS);
  const onVisible = () => { if (document.visibilityState === 'visible') check(); };
  // Vite fires this when a lazy chunk (or its CSS) fails to load: after a deploy, the old file is gone
  const onPreloadError = () => { updateStore.setState({ available: true, stale: true }); };
  // other failed loads (a worker's lazy import, the STEP reader) surface as errors: ask once a minute at most
  let lastErrorCheck = 0;
  const onError = () => {
    if (updateStore.getState().available || Date.now() - lastErrorCheck < 60_000) return;
    lastErrorCheck = Date.now();
    void checkForUpdate();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onError);
  return () => {
    clearTimeout(first); clearInterval(hourly);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onError);
  };
}
