/** Matrix helpers for column-major Mat4 (three's math classes; no renderer code). */
import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { Mat4, Vec3 } from './types';

export interface Trs { position: Vec3; rotationDeg: Vec3; scale: Vec3 }

export const toMatrix4 = (m: ArrayLike<number>) => new Matrix4().fromArray(Array.from(m));
export const toMat4 = (m: Matrix4): Mat4 => new Float32Array(m.elements);

/** Decompose into position, XYZ Euler rotation (degrees) and scale. */
export function decompose(m: ArrayLike<number>): Trs {
  const p = new Vector3(), q = new Quaternion(), s = new Vector3();
  toMatrix4(m).decompose(p, q, s);
  const e = new Euler().setFromQuaternion(q, 'XYZ');
  const deg = (r: number) => { const d = MathUtils.radToDeg(r); return Math.abs(d) < 1e-6 ? 0 : d; };
  return { position: [p.x, p.y, p.z], rotationDeg: [deg(e.x), deg(e.y), deg(e.z)], scale: [s.x, s.y, s.z] };
}

export function compose(t: Trs): Mat4 {
  const q = new Quaternion().setFromEuler(new Euler(...t.rotationDeg.map((d) => MathUtils.degToRad(d)) as Vec3, 'XYZ'));
  return toMat4(new Matrix4().compose(new Vector3(...t.position), q, new Vector3(...t.scale)));
}

/** a · b */
/** Determinant of the linear (3×3) part of a column-major 4×4 matrix: how much it scales volume. */
export const linearDet = (m: ArrayLike<number>) =>
  m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
export const multiply = (a: ArrayLike<number>, b: ArrayLike<number>): Mat4 => toMat4(toMatrix4(a).multiply(toMatrix4(b)));
export const translate = (m: ArrayLike<number>, d: Vec3): Mat4 => { const o = new Float32Array(Array.from(m)); o[12] += d[0]; o[13] += d[1]; o[14] += d[2]; return o; };
