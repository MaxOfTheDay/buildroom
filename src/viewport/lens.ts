/**
 * The camera's lens in window pixels: where the view's centre sits on screen and how big the framed view is.
 * Panes that open, close or resize change the canvas, not the lens, so the scene keeps its size and place on
 * screen and the moving edge just covers or reveals some of it. Only explicit framing (`anchorLens`) moves it.
 * Pure maths, unit-tested in test/viewport/lens.test.ts; `Viewport` turns it into a camera view offset.
 */
export interface Rect { left: number; top: number; width: number; height: number }
export interface Lens {
  /** Centre of the framed view, in window pixels. */
  cx: number; cy: number;
  /** Size of the framed view in pixels; its height is what the camera's vertical field of view spans. */
  w: number; h: number;
  /** Window size when the lens was last set or followed. */
  winW: number; winH: number;
}

/** Frame the view on the canvas as it is now (first draw, F, view buttons, a new volume). */
export function anchorLens(r: Rect, winW: number, winH: number): Lens {
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height, winW, winH };
}

/**
 * The canvas changed from `prev` to `next`. A pane resize (same window) keeps the lens; a window resize moves
 * its centre with the canvas centre, still at the same scale, so the build stays in view without zooming.
 */
export function followResize(lens: Lens, prev: Rect, next: Rect, winW: number, winH: number): Lens {
  if (winW === lens.winW && winH === lens.winH) return lens;
  const dx = next.left + next.width / 2 - (prev.left + prev.width / 2);
  const dy = next.top + next.height / 2 - (prev.top + prev.height / 2);
  return { ...lens, cx: lens.cx + dx, cy: lens.cy + dy, winW, winH };
}

/** Arguments for `PerspectiveCamera.setViewOffset`: the canvas `r` as a window onto the framed view. */
export function viewOffset(lens: Lens, r: Rect) {
  return { fullWidth: lens.w, fullHeight: lens.h, x: r.left - (lens.cx - lens.w / 2), y: r.top - (lens.cy - lens.h / 2), width: r.width, height: r.height };
}
