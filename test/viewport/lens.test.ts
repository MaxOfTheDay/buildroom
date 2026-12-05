import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { anchorLens, followResize, viewOffset, type Lens, type Rect } from '../../src/viewport/lens';

/** Where a world point lands in window pixels, for a camera looking through canvas `r`. */
function onScreen(lens: Lens, r: Rect, p: THREE.Vector3) {
  const cam = new THREE.PerspectiveCamera(35, 1, 1, 5000);
  cam.position.set(300, -400, 300);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  const o = viewOffset(lens, r);
  cam.aspect = o.fullWidth / o.fullHeight;
  cam.setViewOffset(o.fullWidth, o.fullHeight, o.x, o.y, o.width, o.height);
  cam.updateProjectionMatrix();
  const v = p.clone().project(cam);
  return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
}

const points = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(120, -80, 40), new THREE.Vector3(-150, 150, 200)];
const full: Rect = { left: 300, top: 50, width: 1000, height: 700 };

describe('lens: panes crop, they never move or rescale the scene', () => {
  it('a full view is the plain camera (no offset)', () => {
    const o = viewOffset(anchorLens(full, 1600, 900), full);
    expect(o).toEqual({ fullWidth: 1000, fullHeight: 700, x: 0, y: 0, width: 1000, height: 700 });
  });

  it.each([
    ['bottom pane opens', { ...full, height: 480 }],
    ['right panel widens', { ...full, width: 820 }],
    ['left column widens', { ...full, left: 420, width: 880 }],
    ['all at once', { left: 260, top: 50, width: 1100, height: 400 }],
  ])('%s: every point stays on the same window pixel', (_, next: Rect) => {
    const lens = anchorLens(full, 1600, 900);
    const after = followResize(lens, full, next, 1600, 900);
    for (const p of points) {
      const [x0, y0] = onScreen(lens, full, p), [x1, y1] = onScreen(after, next, p);
      expect(x1).toBeCloseTo(x0, 6);
      expect(y1).toBeCloseTo(y0, 6);
    }
  });

  it('a window resize keeps the scale and follows the canvas centre', () => {
    const lens = anchorLens(full, 1600, 900);
    const next = { left: 300, top: 50, width: 800, height: 500 };
    const after = followResize(lens, full, next, 1400, 700);
    expect(after.w).toBe(1000);
    expect(after.h).toBe(700);
    expect(after.cx).toBe(300 + 400);
    expect(after.cy).toBe(50 + 250);
  });
});
