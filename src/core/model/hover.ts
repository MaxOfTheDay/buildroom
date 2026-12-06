/**
 * What the pointer is over, shared by the viewport and the parts list so each shows the other's hover:
 * a copy under the pointer in the viewport lights its row, a row under the pointer lights the part's copies.
 * UI state only (no command, no history).
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Id } from './types';

export interface Hover { instance?: Id; part?: Id }
export const hover = createStore<Hover>()(() => ({}));
export const useHover = <T>(sel: (h: Hover) => T): T => useStore(hover, sel);
/** Set the hovered copy (viewport) or part (list); undefined clears. Ignores repeats. */
export function setHover(h: Hover) {
  const cur = hover.getState();
  if (cur.instance === h.instance && cur.part === h.part) return;
  hover.setState({ instance: h.instance, part: h.part }, true);
}
