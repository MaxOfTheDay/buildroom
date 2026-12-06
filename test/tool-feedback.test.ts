import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { cutCorners, cutOffset, snapCut, toWorld } from '../src/app/tool-marks';
import { dragReadout } from '../src/app/drag-readout';
import { boxInView } from '../src/app/preview-view';
import { previewHost, previewTargets, setPreviewHost } from '../src/core/commands/preview';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

describe('cut plane in the view', () => {
  const c = { bounds: { min: [-60, -40, 0] as [number, number, number], max: [60, 40, 40] as [number, number, number] }, partAxis: 2 as const, flip: false };
  it('places the plane from the copy\'s low side, the other way when the part axis is flipped', () => {
    expect(cutOffset(c, 10)).toBe(10);
    expect(cutOffset({ ...c, flip: true }, 10)).toBe(30);
  });
  it('draws a plane a little wider than the part, at the cut', () => {
    const k = cutCorners(c, 10);
    expect(k).toHaveLength(4);
    for (const p of k) expect(p[2]).toBe(10);
    expect(Math.min(...k.map((p) => p[0]))).toBeLessThan(-60);
    expect(Math.max(...k.map((p) => p[1]))).toBeGreaterThan(40);
    // a copy moved by (5, 0, 2) carries the plane with it
    expect(toWorld([...I.slice(0, 12), 5, 0, 2, 1], k[0])).toEqual([k[0][0] + 5, k[0][1], 12]);
  });
  it('snaps a drag to 1 mm, 0.1 mm with Shift, to the middle when close, inside the part', () => {
    expect(snapCut(12.34, 40, false)).toBe(12);
    expect(snapCut(12.34, 40, true)).toBe(12.3);
    expect(snapCut(19.2, 40, false, 1)).toBe(20);
    expect(snapCut(-3, 40, false)).toBe(0);
    expect(snapCut(55, 40, false)).toBe(40);
  });
});

describe('drag readout', () => {
  it('names the moved axes and the snap', () => {
    expect(dragReadout({ x: 0, y: 0, snap: 'coarse', kind: 'move', axis: 'XY', delta: [20, -10, 0] })).toEqual({ text: 'ΔX +20 mm · ΔY -10 mm', detail: '10 mm steps' });
    expect(dragReadout({ x: 0, y: 0, snap: undefined, kind: 'move', axis: 'Z', delta: [0, 0, 3.25] }).text).toBe('ΔZ +3.3 mm');
    expect(dragReadout({ x: 0, y: 0, snap: 'coarse', kind: 'turn', axis: 'Z', degrees: 90 })).toEqual({ text: 'Z 90°', detail: '15° steps' });
    expect(dragReadout({ x: 0, y: 0, snap: undefined, kind: 'turn', axis: 'X', degrees: 12.345 }).detail).toMatch(/snaps$/);
  });
});

describe('previews out of view', () => {
  const cam = new THREE.PerspectiveCamera(50, 1, 1, 10000);
  cam.position.set(0, -300, 200); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  it('tells in, partly and out', () => {
    expect(boxInView(cam, new THREE.Box3(new THREE.Vector3(-10, -10, 0), new THREE.Vector3(10, 10, 10)))).toBe('in');
    expect(boxInView(cam, new THREE.Box3(new THREE.Vector3(-1000, -10, 0), new THREE.Vector3(10, 10, 10)))).toBe('partly');
    expect(boxInView(cam, new THREE.Box3(new THREE.Vector3(5000, 5000, 0), new THREE.Vector3(5010, 5010, 10)))).toBe('out');
  });
  it('records what a preview moves or swaps until it is disposed', () => {
    setPreviewHost(undefined);
    const off = previewHost().moveInstances(new Map([['a', I]]));
    expect(previewTargets.getState().moved.has('a')).toBe(true);
    const off2 = previewHost().swapMeshes(new Map([['p', { meshId: 'm2' }]]));
    expect(previewTargets.getState().swapped.get('p')).toBe('m2');
    off(); off2();
    expect(previewTargets.getState().moved.size + previewTargets.getState().swapped.size).toBe(0);
  });
});
