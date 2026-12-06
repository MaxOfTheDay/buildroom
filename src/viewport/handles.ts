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

export interface Spot { x: number; y: number; index: number; pinned: boolean }

/**
 * The first candidate inside the safe area wins (candidates in order of preference); if none is, the first
 * candidate in front of the camera is pinned to the safe area's nearest edge, so the handle never disappears.
 */
export function reachableSpot(cands: ScreenPoint[], width: number, height: number, inset: SafeInset = HANDLE_INSET): Spot | undefined {
  if (!cands.length) return undefined;
  const l = Math.min(inset.left, width / 2), r = Math.max(l, width - inset.right);
  const t = Math.min(inset.top, height / 2), b = Math.max(t, height - inset.bottom);
  const inside = cands.findIndex((p) => !p.behind && p.x >= l && p.x <= r && p.y >= t && p.y <= b);
  if (inside >= 0) return { x: cands[inside].x, y: cands[inside].y, index: inside, pinned: false };
  const k = Math.max(0, cands.findIndex((p) => !p.behind));
  const p = cands[k];
  // behind the camera the projection is mirrored: pin to the bottom edge, where "towards you" reads naturally
  if (p.behind) return { x: Math.min(r, Math.max(l, width / 2)), y: b, index: k, pinned: true };
  return { x: Math.min(r, Math.max(l, p.x)), y: Math.min(b, Math.max(t, p.y)), index: k, pinned: true };
}
