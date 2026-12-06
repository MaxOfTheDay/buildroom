import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

/**
 * The pointer chip of the pick tools (Lay flat, Label): what a click does where the pointer is. One chip for the
 * whole viewport, set by whichever pick tool is on (`PickChip` in ViewportHost renders it). Coordinates are in the
 * viewport container's pixels.
 */
export interface PickChipState { x: number; y: number; text: string; detail?: string; tone?: 'warn' }
export const pickChip = createStore<{ chip?: PickChipState }>()(() => ({}));
export const usePickChip = () => useStore(pickChip, (s) => s.chip);
export function setPickChip(chip?: PickChipState) {
  const cur = pickChip.getState().chip;
  if (!chip && !cur) return;
  if (chip && cur && chip.x === cur.x && chip.y === cur.y && chip.text === cur.text && chip.detail === cur.detail && chip.tone === cur.tone) return;
  pickChip.setState({ chip });
}

/**
 * Pointer moves over an element, at most once per frame, with the position in the element's pixels; `leave`
 * when the pointer leaves it or a button is down (a drag orbits, it does not aim).
 */
export function onAim(el: HTMLElement, move: (clientX: number, clientY: number, x: number, y: number) => void, leave: () => void): () => void {
  let frame = 0, last: PointerEvent | undefined;
  const run = () => {
    frame = 0;
    const e = last;
    if (!e) return;
    const r = el.getBoundingClientRect();
    move(e.clientX, e.clientY, e.clientX - r.left, e.clientY - r.top);
  };
  const onMove = (e: PointerEvent) => {
    if (e.buttons) { last = undefined; leave(); return; }
    last = e;
    if (!frame) frame = requestAnimationFrame(run);
  };
  const onLeave = () => { last = undefined; if (frame) cancelAnimationFrame(frame); frame = 0; leave(); };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerleave', onLeave);
  return () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', onLeave); if (frame) cancelAnimationFrame(frame); };
}
