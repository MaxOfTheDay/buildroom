/**
 * Keeping in-scene handles reachable (docs/design-system.md, viewport rule "Handles stay reachable").
 * A handle sits on its geometry, but that geometry can be partly off screen or behind the camera after a zoom or
 * orbit. Every handle drawn over the viewport picks its spot through `reachableSpot`: the first candidate that
 * is on screen (inside the safe area, clear of the toolbars), else the preferred one pinned to the nearest edge.
 */

/** A candidate spot in viewport pixels; `behind` when the point is behind the camera (no valid projection). */
export interface ScreenPoint { x: number; y: number; behind?: boolean }
/** Margins kept clear of the viewport's edges and its toolbars, in pixels. */
export interface SafeInset { top: number; right: number; bottom: number; left: number }
/** Clear of the part strip (left), the view toolbar (top), the camera toolbar, legend and status line (bottom). */
export const HANDLE_INSET: SafeInset = { top: 64, right: 24, bottom: 72, left: 64 };

/** `flip`: the tag goes to the left of the knob (there was no room on its right). */
export interface Spot { x: number; y: number; index: number; pinned: boolean; flip?: boolean }
/** A screen rectangle in viewport pixels (a control a handle must not sit under, such as the view cube). */
export interface Rect { left: number; top: number; right: number; bottom: number }
/**
 * What a handle covers around its spot: the knob is centred on it and the tag runs to its right (`PlaneHandle`).
 * A candidate whose tag fits neither right nor left of the knob (inside the view and clear of the `avoid`
 * rectangles) is passed over while another candidate fits.
 */
export interface Footprint { right: number; half: number; avoid: Rect[] }
const overlaps = (p: ScreenPoint, f: Footprint, flip: boolean) => {
  const lo = flip ? p.x - f.right : p.x - 8, hi = flip ? p.x + 8 : p.x + f.right;
  return f.avoid.some((r) => lo < r.right && hi > r.left && p.y - f.half < r.bottom && p.y + f.half > r.top);
};

/**
 * The first candidate inside the safe area wins (candidates in order of preference); if none is, the first
 * candidate in front of the camera is pinned to the safe area's nearest edge, so the handle never disappears.
 */
export function reachableSpot(cands: ScreenPoint[], width: number, height: number, inset: SafeInset = HANDLE_INSET, foot?: Footprint): Spot | undefined {
  if (!cands.length) return undefined;
  const l = Math.min(inset.left, width / 2), r = Math.max(l, width - inset.right);
  const t = Math.min(inset.top, height / 2), b = Math.max(t, height - inset.bottom);
  const onScreen = (p: ScreenPoint) => !p.behind && p.x >= l && p.x <= r && p.y >= t && p.y <= b;
  // with a footprint: the tag must also fit in the view and stay off the controls, on the knob's right or else its
  // left; when no candidate allows either, any spot on screen
  if (foot) for (let k = 0; k < cands.length; k++) {
    const p = cands[k];
    if (!onScreen(p)) continue;
    if (p.x + foot.right <= width && !overlaps(p, foot, false)) return { x: p.x, y: p.y, index: k, pinned: false };
    if (p.x - foot.right >= 0 && !overlaps(p, foot, true)) return { x: p.x, y: p.y, index: k, pinned: false, flip: true };
  }
  const inside = cands.findIndex(onScreen);
  if (inside >= 0) return { x: cands[inside].x, y: cands[inside].y, index: inside, pinned: false };
  const k = Math.max(0, cands.findIndex((p) => !p.behind));
  const p = cands[k];
  // behind the camera the projection is mirrored: pin to the bottom edge, where "towards you" reads naturally
  if (p.behind) return { x: Math.min(r, Math.max(l, width / 2)), y: b, index: k, pinned: true };
  return { x: Math.min(r, Math.max(l, p.x)), y: Math.min(b, Math.max(t, p.y)), index: k, pinned: true };
}
