/**
 * Labels are stored in part coordinates, so a command that changes a part's geometry moves them with it: a scale
 * (about the part's origin, as the worker scales) moves the point and turns the normal; a cut hands each label to the
 * piece its point lies in, in that piece's frame.
 */
import type { Draft } from 'immer';
import type { Build, Id, InstanceLabel, Vec3 } from './types';

const unit = (v: Vec3): Vec3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** A label on a part scaled by `f` about its origin (normals by the inverse transpose). */
export const scaledLabel = (l: InstanceLabel, f: Vec3): InstanceLabel => ({
  ...l,
  placement: {
    ...l.placement,
    point: [l.placement.point[0] * f[0], l.placement.point[1] * f[1], l.placement.point[2] * f[2]],
    normal: unit([l.placement.normal[0] / f[0], l.placement.normal[1] / f[1], l.placement.normal[2] / f[2]]),
  },
});

/** Scales the labels of every copy of `partId` in a draft build. */
export function scaleLabels(d: Draft<Build>, partId: Id, f: Vec3) {
  for (const i of Object.values(d.instances)) {
    if (i.partId === partId && i.labels?.length) i.labels = i.labels.map((l) => scaledLabel(l as InstanceLabel, f));
  }
}

/**
 * The labels that go with one piece of a cut: those whose point lies on its side of the plane (`axis` = `at` in the
 * cut part's frame), moved into the piece's frame (`offset`: where the piece's origin sat in the part's frame).
 */
export function labelsForPiece(labels: readonly InstanceLabel[] | undefined, axis: 0 | 1 | 2, at: number, side: 'above' | 'below', offset: Vec3 = [0, 0, 0]): InstanceLabel[] | undefined {
  const mine = (labels ?? []).filter((l) => (l.placement.point[axis] >= at) === (side === 'above'));
  if (!mine.length) return undefined;
  return mine.map((l) => ({ ...l, placement: { ...l.placement, point: [l.placement.point[0] - offset[0], l.placement.point[1] - offset[1], l.placement.point[2] - offset[2]] } }));
}
