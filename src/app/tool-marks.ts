import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Id, Vec3 } from '../core/model/types';
import { scene } from '../core/model/store';
import { meshes } from '../geometry/client';
import { instanceBounds } from '../core/model/bounds';
import { AXIS_COLOR } from '../viewport/section';
import type { Viewport } from '../viewport/viewport';

/**
 * What an open part tool is defining, for the view (docs/design-system.md "Picking in the view", rule 3). The tool
 * panel publishes it here; `bindToolMarks` draws it (`Viewport.toolMarks`) and the handles over the view read it.
 *
 * - Cut: the plane on the copy the tool opened on (part frame: `partAxis` at `offset`; the panel's build terms:
 *   `axis`, `at` from the copy's low side, `flip` when the part axis runs the other way), the piece that goes when one
 *   side is kept, and `commit` to move the plane from the view (the panel then previews the cut there).
 * - Scale part: the copies' boxes before the change and the part's size now and after.
 */
export interface CutMark {
  partId: Id;
  transform: ArrayLike<number>;
  bounds: { min: Vec3; max: Vec3 };
  partAxis: 0 | 1 | 2;
  axis: 'x' | 'y' | 'z';
  flip: boolean;
  /** the plane's distance from the copy's low side along `axis` (what the field shows) */
  at: number;
  /** the part's size along the cut */
  size: number;
  /** the piece that goes (Keep one side), drawn as a ghost on every copy of the part */
  gone?: { meshId: Id; offset: Vec3 };
  commit(at: number): void;
}
/** `instanceIds`: only these copies change (Scale part › This copy only); otherwise every copy of `partIds`. */
export interface ScaleMark { partIds: Id[]; instanceIds?: Id[]; now?: number[]; after?: number[] }

interface ToolMarksState { cut?: CutMark; scale?: ScaleMark; /** the cut handle is hovered or dragged: the plane brightens */ hot?: boolean }
export const toolMarks = createStore<ToolMarksState>()(() => ({}));
export const useToolMarks = <T,>(f: (s: ToolMarksState) => T) => useStore(toolMarks, f);
export const setCutMark = (cut?: CutMark) => toolMarks.setState({ cut, ...(cut ? {} : { hot: false }) });
export const setScaleMark = (scale?: ScaleMark) => toolMarks.setState({ scale });
/** Move the drawn plane while its handle drags (the preview follows on release). */
export const dragCutTo = (at: number) => { const c = toolMarks.getState().cut; if (c && c.at !== at) toolMarks.setState({ cut: { ...c, at } }); };
export const setCutHot = (hot: boolean) => { if (toolMarks.getState().hot !== hot) toolMarks.setState({ hot }); };

/** The plane's offset in the part frame for a distance `at` from the copy's low side. */
export const cutOffset = (c: Pick<CutMark, 'bounds' | 'partAxis' | 'flip'>, at: number) => (c.flip ? c.bounds.max[c.partAxis] - at : c.bounds.min[c.partAxis] + at);

/** Dragging the cut plane: */
/** Drag step: 1 mm, 0.1 mm with Shift (docs/design-system.md "Picking in the view", rule 4). */
export const cutStep = (fine: boolean) => (fine ? 0.1 : 1);
/** A dragged plane position: on the step grid, on the middle when close to it, inside the part. */
export function snapCut(at: number, size: number, fine: boolean, middleTol = 0): number {
  const mid = size / 2;
  if (Math.abs(at - mid) <= middleTol) return +mid.toFixed(2);
  const st = cutStep(fine);
  return Math.min(size, Math.max(0, +(Math.round(at / st) * st).toFixed(2)));
}

/** Margin around the part on the plane, so its edge shows past the part's outline. */
const MARGIN = 0.08;

/** The plane's four corners in the part frame (around it in order), a little wider than the part. */
export function cutCorners(c: Pick<CutMark, 'bounds' | 'partAxis' | 'flip'>, at: number): Vec3[] {
  const j = c.partAxis, [u, v] = [0, 1, 2].filter((k) => k !== j);
  const { min, max } = c.bounds;
  const m = Math.max(2, MARGIN * Math.max(max[u] - min[u], max[v] - min[v]));
  const off = cutOffset(c, at);
  const p = (cu: number, cv: number): Vec3 => { const q: Vec3 = [0, 0, 0]; q[j] = off; q[u] = cu; q[v] = cv; return q; };
  return [p(min[u] - m, min[v] - m), p(max[u] + m, min[v] - m), p(max[u] + m, max[v] + m), p(min[u] - m, max[v] + m)];
}

/** A part-frame point in the build under a copy's transform (column-major). */
export function toWorld(t: ArrayLike<number>, p: readonly number[]): Vec3 {
  return [0, 1, 2].map((r) => t[r] * p[0] + t[4 + r] * p[1] + t[8 + r] * p[2] + t[12 + r]) as Vec3;
}

const translated = (t: ArrayLike<number>, d: Vec3) => { const m = Array.from(t); for (let r = 0; r < 3; r++) m[12 + r] = t[12 + r] + t[r] * d[0] + t[4 + r] * d[1] + t[8 + r] * d[2]; return m; };

/** Draws the open tool's marks in the view while they are published. */
export function bindToolMarks(vp: Viewport): () => void {
  const draw = () => {
    const { cut, scale, hot } = toolMarks.getState();
    const s = scene.getState();
    if (cut) {
      vp.toolMarks.showPlane(cutCorners(cut, cut.at).flatMap((p) => toWorld(cut.transform, p)), AXIS_COLOR[cut.axis], !!hot);
      const g = cut.gone && meshes.buffers(cut.gone.meshId);
      const copies = Object.values(s.build.instances).filter((i) => i.partId === cut.partId);
      vp.toolMarks.showGhost(g && cut.gone ? { positions: g.positions, index: g.lods[0] } : undefined, cut.gone ? copies.map((i) => translated(i.transform, cut.gone!.offset)) : []);
    } else { vp.toolMarks.showPlane(undefined); vp.toolMarks.showGhost(undefined); }
    if (scale) {
      const ids = new Set(scale.partIds), only = scale.instanceIds && new Set(scale.instanceIds);
      const boxes = Object.values(s.build.instances).filter((i) => (only ? only.has(i.id) : ids.has(i.partId))).slice(0, BOX_LIMIT)
        .map((i) => instanceBounds(meshes.info(s.build.parts[i.partId]?.meshId), i.transform)).filter((b) => !!b);
      vp.toolMarks.showBoxes(boxes);
    } else vp.toolMarks.showBoxes(undefined);
  };
  draw();
  const off = toolMarks.subscribe(draw);
  const offMesh = meshes.onChange(draw);
  return () => { off(); offMesh(); vp.toolMarks.clear(); };
}

/** More boxes than this tell nothing more and cost a rebuild per change. */
const BOX_LIMIT = 200;
