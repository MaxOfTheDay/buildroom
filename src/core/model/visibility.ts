/**
 * Which copies are hidden in the viewport. A view state, like the camera: not a command, not undone, not saved,
 * and never read by checks or export (a hidden copy is still in the build). Cleared when a new session starts.
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Id } from './types';
import { onNewSession, scene, select } from './store';

export interface VisibilityState { hidden: ReadonlySet<Id> }

export const visibility = createStore<VisibilityState>()(() => ({ hidden: new Set() }));
export const useVisibility = <T>(pick: (s: VisibilityState) => T): T => useStore(visibility, pick);

const set = (hidden: Set<Id>) => visibility.setState({ hidden });
/** Copies that still exist (removed copies drop out of the hidden set as soon as it changes). */
const live = (ids: Iterable<Id>) => { const inst = scene.getState().build.instances; return [...ids].filter((id) => inst[id]); };

export const isHidden = (id: Id) => visibility.getState().hidden.has(id);
/** Hidden copies that are still in the build. */
export const hiddenIds = (): Id[] => live(visibility.getState().hidden);

/** Hide these copies; a hidden copy leaves the selection (nothing acts on what you cannot see). */
export function hide(ids: Id[]) {
  if (!ids.length) return;
  set(new Set(live([...visibility.getState().hidden, ...ids])));
  const sel = scene.getState().selection;
  if (sel.some((id) => ids.includes(id))) select(sel.filter((id) => !ids.includes(id)));
}

export function show(ids: Id[]) {
  const h = visibility.getState().hidden;
  if (!ids.some((id) => h.has(id))) return;
  set(new Set(live([...h].filter((id) => !ids.includes(id)))));
}

/** Show only these copies: every other copy is hidden, these are shown. */
export function isolate(ids: Id[]) {
  if (!ids.length) return;
  const keep = new Set(ids);
  set(new Set(Object.keys(scene.getState().build.instances).filter((id) => !keep.has(id))));
}

export const showAll = () => { if (visibility.getState().hidden.size) set(new Set()); };

onNewSession(showAll);
