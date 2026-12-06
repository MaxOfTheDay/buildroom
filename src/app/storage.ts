/**
 * How much room the browser gives Buildroom's autosave, and whether it may evict it.
 *
 * - Usage: `navigator.storage.estimate()` after a save (at most every 5 minutes) and on start. From 80% the
 *   build menu says how full it is; from 95% its warning dot shows too, since the next big save may fail.
 *   Nothing opens by itself (calm rules).
 * - Persistence: Chrome, Edge and Safari decide `persist()` silently, so autosave asks once at start. Firefox
 *   asks the user with a prompt instead, so there it is only asked from a click: "Keep builds in this browser"
 *   in Settings and the palette, shown until granted.
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

export interface StorageState {
  /** usage / quota, when the browser says */
  fraction?: number;
  /** the browser keeps the build under storage pressure */
  persisted?: boolean;
}
export const storageStore = createStore<StorageState>(() => ({}));
export const useStorage = <T,>(pick: (s: StorageState) => T) => useStore(storageStore, pick);

export const STORAGE_NOTE = 0.8;
export const STORAGE_WARN = 0.95;
const EVERY_MS = 5 * 60_000;

const manager = (): StorageManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.storage);

/** Firefox shows a permission prompt for `persist()`; the other engines grant or refuse silently. */
export const persistPrompts = (ua = typeof navigator === 'undefined' ? '' : navigator.userAgent) => /\bFirefox\//.test(ua);

let last = 0;
/** Read usage and persistence (throttled unless `force`). */
export async function checkStorage(force = false): Promise<void> {
  const m = manager();
  if (!m?.estimate || (!force && Date.now() - last < EVERY_MS)) return;
  last = Date.now();
  try {
    const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([m.estimate(), m.persisted?.() ?? Promise.resolve(undefined)]);
    storageStore.setState({ fraction: quota > 0 ? usage / quota : undefined, persisted });
  } catch { /* estimate is advisory */ }
}

/** At start: ask for persistence where that never prompts. */
export function askPersistQuietly(): void {
  if (persistPrompts()) return;
  void manager()?.persist?.().then((persisted) => storageStore.setState({ persisted })).catch(() => {});
}

/** From a click (Firefox): ask the user to let the browser keep builds. */
export async function keepInBrowser(): Promise<void> {
  const persisted = await manager()?.persist?.().catch(() => false);
  storageStore.setState({ persisted: !!persisted });
}

/** "Keep builds in this browser" is offered only where asking means a prompt and it isn't granted yet. */
export const offerPersist = (s: StorageState = storageStore.getState()) => persistPrompts() && s.persisted === false;

/** The build menu's line about storage, from 80% full. */
export function storageNote(s: StorageState): { text: string; warn: boolean } | undefined {
  if (s.fraction === undefined || s.fraction < STORAGE_NOTE) return undefined;
  const pct = Math.min(100, Math.round(s.fraction * 100));
  return { text: `Browser storage ${pct}% full. Save big builds as files.`, warn: s.fraction >= STORAGE_WARN };
}
