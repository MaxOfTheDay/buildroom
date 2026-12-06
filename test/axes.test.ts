import { describe, expect, it } from 'vitest';
import { Matrix4 } from 'three';
import { axisPermutation, partAxisFor, partFaceFor, sameAxes } from '../src/core/model/axes';

const turn = (axis: 'x' | 'y' | 'z', deg: number) => {
  const m = new Matrix4();
  const r = (deg * Math.PI) / 180;
  if (axis === 'x') m.makeRotationX(r); else if (axis === 'y') m.makeRotationY(r); else m.makeRotationZ(r);
  return Float32Array.from(m.elements);
};
const I = Float32Array.from(new Matrix4().elements);

describe('build axes vs part axes', () => {
  it('maps straight through an unturned copy', () => {
    expect(partAxisFor(I, 'z')).toEqual({ axis: 'z', flip: false, square: true });
    expect(partFaceFor(I, '+z')).toBe('+z');
    expect(axisPermutation(I)).toEqual([0, 1, 2]);
  });
  it('follows a quarter turn about X: the build top is the part front (−Y)', () => {
    const t = turn('x', 90); // part +Y → build +Z, part +Z → build −Y
    expect(partAxisFor(t, 'z')).toMatchObject({ axis: 'y', flip: false, square: true });
    expect(partAxisFor(t, 'y')).toMatchObject({ axis: 'z', flip: true });
    expect(partFaceFor(t, '+z')).toBe('+y');
    expect(partFaceFor(t, '-y')).toBe('+z');
    expect(axisPermutation(t)).toEqual([0, 2, 1]);
    expect(sameAxes(t, I)).toBe(false);
  });
  it('says when a copy is turned at an angle', () => {
    expect(partAxisFor(turn('x', 45), 'z').square).toBe(false);
  });
});
