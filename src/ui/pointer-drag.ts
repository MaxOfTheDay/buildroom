/**
 * The one way to follow a press: pane handles, plane handles, the viewport's clicks and box select.
 * Call `startDrag` from a pointerdown handler; it
 * - captures the pointer on the element that got the pointerdown and follows it on the window, so moves
 *   and the release arrive even when the pointer leaves the element or the window;
 * - marks <html> as `dragging` for the whole press: no text gets selected and the cursor stays put
 *   (see `.dragging` in app.css);
 * - calls `end` exactly once: on release, or cancelled on pointercancel, lost capture, window blur or Esc;
 * - tells a click from a drag: `dragged` turns true once the pointer has travelled past `threshold`
 *   pixels from where it went down and stays true, so a drag that comes back to its start is no click;
 * - notes whether the press only closed an open menu or popover (`dismissed`), so it does not also click.
 */

/** Pixels the pointer may travel before a press counts as a drag rather than a click. */
export const DRAG_THRESHOLD = 4;

export interface DragMove { dx: number; dy: number; dragged: boolean; event: PointerEvent }
export interface DragEnd { dx: number; dy: number; dragged: boolean; cancelled: boolean; dismissed: boolean; event?: PointerEvent }
export interface DragHandlers {
  move?(d: DragMove): void;
  end?(d: DragEnd): void;
  /** Cursor shown everywhere while the press lasts (e.g. 'col-resize'); default: unchanged. */
  cursor?: string;
  threshold?: number;
}

type DownEvent = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'currentTarget'>;

// a menu or popover that is open when the press starts; tooltips don't count
const OPEN_LAYER = '[data-radix-popper-content-wrapper] :is([role=menu], [role=dialog], [role=listbox])';

/** Follows one press. Returns a function that cancels it. */
export function startDrag(e: DownEvent, h: DragHandlers): () => void {
  const el = e.currentTarget as Element | null;
  const doc = el?.ownerDocument ?? document;
  const win = doc.defaultView ?? window;
  const root = doc.documentElement;
  const { pointerId, clientX: x0, clientY: y0 } = e;
  const threshold = h.threshold ?? DRAG_THRESHOLD;
  const dismissed = !!doc.querySelector(OPEN_LAYER);
  let dx = 0, dy = 0, dragged = false, done = false;

  try { el?.setPointerCapture(pointerId); } catch { /* pointer already gone: the release still ends us */ }
  root.classList.add('dragging');
  if (h.cursor) root.style.setProperty('--drag-cursor', h.cursor);

  const finish = (cancelled: boolean, event?: PointerEvent) => {
    if (done) return;
    done = true;
    win.removeEventListener('pointermove', onMove as EventListener);
    win.removeEventListener('pointerup', onUp as EventListener);
    win.removeEventListener('pointercancel', onCancel as EventListener);
    el?.removeEventListener('lostpointercapture', onLost as EventListener);
    win.removeEventListener('blur', onBlur);
    win.removeEventListener('keydown', onKey, true);
    try { if (el?.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId); } catch { /* already released */ }
    root.classList.remove('dragging');
    root.style.removeProperty('--drag-cursor');
    h.end?.({ dx, dy, dragged, cancelled, dismissed, event });
  };
  const ours = (ev: PointerEvent) => ev.pointerId === pointerId;
  const onMove = (ev: PointerEvent) => {
    if (!ours(ev)) return;
    dx = ev.clientX - x0; dy = ev.clientY - y0;
    if (!dragged && Math.hypot(dx, dy) > threshold) dragged = true;
    h.move?.({ dx, dy, dragged, event: ev });
  };
  const onUp = (ev: PointerEvent) => {
    if (!ours(ev)) return;
    dx = ev.clientX - x0; dy = ev.clientY - y0;
    if (!dragged && Math.hypot(dx, dy) > threshold) dragged = true;
    finish(false, ev);
  };
  const onCancel = (ev: PointerEvent) => { if (ours(ev)) finish(true, ev); };
  // Another listener releasing capture inside the same pointerup (OrbitControls, TransformControls) must
  // not turn a click into a cancel: only cancel if no release follows in this task.
  const onLost = (ev: PointerEvent) => { if (ours(ev)) setTimeout(() => finish(true), 0); };
  const onBlur = () => finish(true);
  const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(true); } };

  win.addEventListener('pointermove', onMove as EventListener);
  win.addEventListener('pointerup', onUp as EventListener);
  win.addEventListener('pointercancel', onCancel as EventListener);
  el?.addEventListener('lostpointercapture', onLost as EventListener);
  win.addEventListener('blur', onBlur);
  win.addEventListener('keydown', onKey, true);
  return () => finish(true);
}
