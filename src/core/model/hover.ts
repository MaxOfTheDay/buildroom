/**
 * What the pointer is over, shared by the viewport and the parts list so each shows the other's hover:
 * a copy under the pointer in the viewport lights its row, a row under the pointer lights the part's copies.
 * UI state only (no command, no history).
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Id } from './types';

/**
 * `targets`: the copies a pointed-at fix button will change (src/app/FixButton.tsx), lit in the 3D view and their
 * rows in the parts list, the same look as a hovered row.
 */
export interface Hover { instance?: Id; part?: Id; targets?: readonly Id[] }
export const hover = createStore<Hover>()(() => ({}));
export const useHover = <T>(sel: (h: Hover) => T): T => useStore(hover, sel);
/** Set the hovered copy (viewport), part (list) or a fix's target copies; {} clears. Ignores repeats. */
export function setHover(h: Hover) {
  const cur = hover.getState();
  if (cur.instance === h.instance && cur.part === h.part && cur.targets === h.targets) return;
  hover.setState({ instance: h.instance, part: h.part, targets: h.targets }, true);
}

/**
 * The 3D view's pointer left or started a drag: clear its copy, but not a fix button's targets, which the pointer
 * may have just moved onto (the canvas can report leaving after the button reports entering).
 */
export function clearPointerHover() {
  if (!hover.getState().targets) setHover({});
}
