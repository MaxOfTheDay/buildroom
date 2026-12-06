/**
 * Build axes vs a part's own axes. Tools that act in part space (Cut, Label, Scale part) speak in build terms: "Top"
 * is up and "Z" is height for the copy the tool opened on. These map a build axis or side to the part axis under a
 * copy's transform (the part axis that lines up best), and back.
 */
import type { Vec3 } from './types';

export type Axis = 'x' | 'y' | 'z';
export const AXES: readonly Axis[] = ['x', 'y', 'z'];
const K: Record<Axis, number> = { x: 0, y: 1, z: 2 };

/** The part's axis `j` as a build direction (column j of the linear part, normalised). */
function column(t: ArrayLike<number>, j: number): Vec3 {
  const v: Vec3 = [t[j * 4], t[j * 4 + 1], t[j * 4 + 2]];
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export interface AxisMap {
  /** the part axis that runs along the build axis */
  axis: Axis;
  /** true when the part axis points the other way (the build's low side is the part's high side) */
  flip: boolean;
  /** false when the copy is turned at an angle, so the part axis only roughly follows the build axis */
  square: boolean;
}

/** Which part axis runs along build axis `w` for a copy with transform `t`. */
export function partAxisFor(t: ArrayLike<number>, w: Axis): AxisMap {
  let best = 0, cos = 0;
  for (let j = 0; j < 3; j++) { const c = column(t, j)[K[w]]; if (Math.abs(c) > Math.abs(cos)) { cos = c; best = j; } }
  return { axis: AXES[best], flip: cos < 0, square: Math.abs(cos) > 0.999 };
}

/** For each build axis, the part axis along it (a permutation for square turns). */
export const axisPermutation = (t: ArrayLike<number>): [number, number, number] => AXES.map((w) => K[partAxisFor(t, w).axis]) as [number, number, number];

/** True when the copy's part axes line up with the build's (any quarter turns). */
export const isSquare = (t: ArrayLike<number>) => AXES.every((w) => partAxisFor(t, w).square);

/** True when two copies map every build axis to the same part axis and direction. */
export const sameAxes = (a: ArrayLike<number>, b: ArrayLike<number>) => AXES.every((w) => {
  const x = partAxisFor(a, w), y = partAxisFor(b, w);
  return x.axis === y.axis && x.flip === y.flip;
});

export type Face = '+z' | '-z' | '+x' | '-x' | '+y' | '-y';

/** The part face that faces build side `face` on a copy with transform `t` ("+z" = the side facing up). */
export function partFaceFor(t: ArrayLike<number>, face: Face): Face {
  const m = partAxisFor(t, face[1] as Axis);
  const up = (face[0] === '+') !== m.flip;
  return `${up ? '+' : '-'}${m.axis}` as Face;
}
