import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { followAnchors, type Spot } from '../src/viewport/anchors';

function fakeView() {
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 1000);
  camera.position.set(0, -100, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const listeners = new Set<() => void>();
  return {
    camera, container: { clientWidth: 200, clientHeight: 200 },
    onCamera(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); },
    move() { for (const fn of listeners) fn(); },
    listeners,
  };
}

describe('followAnchors', () => {
  it('reports at once, also an empty set, so a removed overlay never stays', () => {
    const vp = fakeView();
    const seen: Spot[][] = [];
    const stop = followAnchors(vp, [{ id: 'a', p: new THREE.Vector3(0, 0, 0) }], (s) => seen.push(s));
    expect(seen).toEqual([[{ id: 'a', x: 100, y: 100 }]]);
    stop();
    // the lock is removed: the next run has no anchors and must still clear the badge
    followAnchors(vp, [], (s) => seen.push(s));
    expect(seen.at(-1)).toEqual([]);
  });

  it('follows the camera and stops listening', () => {
    const vp = fakeView();
    const seen: Spot[][] = [];
    const stop = followAnchors(vp, [{ id: 'a', p: new THREE.Vector3(0, 0, 0) }], (s) => seen.push(s));
    vp.move(); // nothing moved: no new report
    expect(seen).toHaveLength(1);
    vp.camera.position.set(10, -100, 0); vp.camera.updateMatrixWorld();
    vp.move();
    expect(seen).toHaveLength(2);
    expect(seen[1][0].x).toBeLessThan(100);
    stop();
    expect(vp.listeners.size).toBe(0);
  });

  it('tells copies apart at the same pixel', () => {
    const vp = fakeView();
    const seen: Spot[][] = [];
    followAnchors(vp, [{ id: 'a', p: new THREE.Vector3() }], (s) => seen.push(s));
    followAnchors(vp, [{ id: 'b', p: new THREE.Vector3() }], (s) => seen.push(s));
    expect(seen.map((s) => s[0].id)).toEqual(['a', 'b']);
  });

  it('leaves out points behind the camera or outside the view', () => {
    const vp = fakeView();
    let spots: Spot[] = [];
    followAnchors(vp, [{ id: 'back', p: new THREE.Vector3(0, -200, 0) }, { id: 'out', p: new THREE.Vector3(500, 0, 0) }], (s) => { spots = s; });
    expect(spots).toEqual([]);
  });
});
