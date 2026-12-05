import { describe, expect, it, vi } from 'vitest';
import { startDrag, type DragEnd } from '../../src/ui/pointer-drag';

/** A window, a document and an element that capture pointers, enough for startDrag in node. */
function setup(opts: { menuOpen?: boolean } = {}) {
  const win = new EventTarget();
  const classes = new Set<string>();
  const style = new Map<string, string>();
  const doc = {
    defaultView: win,
    documentElement: {
      classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
      style: { setProperty: (k: string, v: string) => style.set(k, v), removeProperty: (k: string) => style.delete(k) },
    },
    querySelector: () => (opts.menuOpen ? {} : null),
  };
  const captured = new Set<number>();
  const el = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    setPointerCapture: (id: number) => captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => captured.delete(id),
  });
  const ev = (type: string, x: number, y: number, pointerId = 1) => Object.assign(new Event(type), { clientX: x, clientY: y, pointerId });
  // pointer events bubble from the element to the window
  const fire = (type: string, x = 0, y = 0, pointerId = 1) => { const e = ev(type, x, y, pointerId); el.dispatchEvent(e); win.dispatchEvent(e); };
  const down = { pointerId: 1, clientX: 10, clientY: 10, currentTarget: el as unknown as Element };
  return { win, el, classes, style, captured, fire, down };
}

describe('startDrag', () => {
  it('a press that stays within the threshold is a click', () => {
    const t = setup();
    const end = vi.fn<(d: DragEnd) => void>();
    startDrag(t.down, { end });
    expect(t.captured.has(1)).toBe(true);
    expect(t.classes.has('dragging')).toBe(true);
    t.fire('pointermove', 12, 12);
    t.fire('pointerup', 12, 12);
    expect(end).toHaveBeenCalledOnce();
    expect(end.mock.calls[0][0]).toMatchObject({ dx: 2, dy: 2, dragged: false, cancelled: false, dismissed: false });
    expect(t.classes.has('dragging')).toBe(false);
    expect(t.captured.has(1)).toBe(false);
  });

  it('once past the threshold it stays a drag, even back at the start', () => {
    const t = setup();
    const end = vi.fn<(d: DragEnd) => void>();
    const moves: number[] = [];
    startDrag(t.down, { move: (d) => moves.push(d.dx), end });
    t.fire('pointermove', 30, 10);
    t.fire('pointermove', 10, 10);
    t.fire('pointerup', 10, 10);
    expect(moves).toEqual([20, 0]);
    expect(end.mock.calls[0][0]).toMatchObject({ dx: 0, dragged: true, cancelled: false });
  });

  it('ignores other pointers', () => {
    const t = setup();
    const end = vi.fn();
    const move = vi.fn();
    startDrag(t.down, { move, end });
    t.fire('pointermove', 50, 50, 2);
    t.fire('pointerup', 50, 50, 2);
    expect(move).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });

  it.each([
    ['pointercancel', (t: ReturnType<typeof setup>) => t.fire('pointercancel')],
    ['window blur', (t: ReturnType<typeof setup>) => t.win.dispatchEvent(new Event('blur'))],
    ['Esc', (t: ReturnType<typeof setup>) => t.win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }))],
  ])('%s ends it cancelled, once, and cleans up', (_name, cancel) => {
    const t = setup();
    const end = vi.fn<(d: DragEnd) => void>();
    startDrag(t.down, { end, cursor: 'col-resize' });
    expect(t.style.get('--drag-cursor')).toBe('col-resize');
    cancel(t);
    t.fire('pointerup', 40, 40);
    expect(end).toHaveBeenCalledOnce();
    expect(end.mock.calls[0][0].cancelled).toBe(true);
    expect(t.classes.has('dragging')).toBe(false);
    expect(t.style.has('--drag-cursor')).toBe(false);
  });

  it('lost capture followed by the release in the same task is still a release', async () => {
    const t = setup();
    const end = vi.fn<(d: DragEnd) => void>();
    startDrag(t.down, { end });
    t.el.dispatchEvent(Object.assign(new Event('lostpointercapture'), { pointerId: 1 })); // e.g. OrbitControls released first
    t.fire('pointerup', 10, 10);
    await new Promise((r) => setTimeout(r, 1));
    expect(end).toHaveBeenCalledOnce();
    expect(end.mock.calls[0][0].cancelled).toBe(false);
  });

  it('lost capture without a release cancels', async () => {
    const t = setup();
    const end = vi.fn<(d: DragEnd) => void>();
    startDrag(t.down, { end });
    t.el.dispatchEvent(Object.assign(new Event('lostpointercapture'), { pointerId: 1 }));
    await new Promise((r) => setTimeout(r, 1));
    expect(end).toHaveBeenCalledOnce();
    expect(end.mock.calls[0][0].cancelled).toBe(true);
  });

  it('a press while a menu is open only dismisses it', () => {
    const t = setup({ menuOpen: true });
    const end = vi.fn<(d: DragEnd) => void>();
    startDrag(t.down, { end });
    t.fire('pointerup', 10, 10);
    expect(end.mock.calls[0][0]).toMatchObject({ dragged: false, cancelled: false, dismissed: true });
  });

  it('the returned function cancels', () => {
    const t = setup();
    const end = vi.fn<(d: DragEnd) => void>();
    const cancel = startDrag(t.down, { end });
    cancel();
    cancel();
    expect(end).toHaveBeenCalledOnce();
    expect(end.mock.calls[0][0].cancelled).toBe(true);
  });
});
