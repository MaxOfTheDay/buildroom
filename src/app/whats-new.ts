/**
 * What's new after an update: the merged pull requests since the version this browser ran last (one line each,
 * from their titles; scripts/whats-new.ts at build time). Shown once, quietly: a "What's new" icon in the top
 * bar's reserved update slot for this session, never opened by itself; About Buildroom keeps the recent list.
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { BUILD_INFO } from './about';

export interface Change { pr: number; title: string; date: string; commit: string }
declare const __WHATS_NEW__: Change[];
/** Newest first. */
export const CHANGES: Change[] = typeof __WHATS_NEW__ === 'undefined' ? [] : __WHATS_NEW__;

export const REPO = 'https://github.com/MaxOfTheDay/buildroom';
const KEY = 'buildroom.seenVersion';
/** When the last seen version is not in the list (long away, or not a merge), show this many. */
const FALLBACK = 5;

/** "2026.12.06 (d988afe)" */
export const versionLabel = (b: { version: string; commit: string } = BUILD_INFO) => (b.commit ? `${b.version} (${b.commit})` : b.version);

/** What changed between the version seen last (`seen`, a commit) and this one (`current`). */
export function changesSince(seen: string | null, current: string, changes: Change[] = CHANGES): Change[] {
  if (!seen || !current || seen === current) return [];
  const i = changes.findIndex((c) => c.commit === seen);
  return changes.slice(0, i >= 0 ? i : FALLBACK);
}

export interface WhatsNewState { changes: Change[]; open: boolean }
export const whatsNewStore = createStore<WhatsNewState>(() => ({ changes: [], open: false }));
export const useWhatsNew = <T,>(pick: (s: WhatsNewState) => T) => useStore(whatsNewStore, pick);

/** Closing the list ends it for this session (it has been seen). */
export function setWhatsNewOpen(open: boolean) {
  whatsNewStore.setState(open ? { open } : { open: false, changes: [] });
}

/** At start: compare with the version this browser ran last, then remember this one. A first visit shows nothing. */
export function startWhatsNew(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): void {
  const current = BUILD_INFO.commit;
  if (!current || !storage) return;
  try {
    const changes = changesSince(storage.getItem(KEY), current);
    storage.setItem(KEY, current);
    if (changes.length) whatsNewStore.setState({ changes });
  } catch { /* storage refused: nothing to show */ }
}
