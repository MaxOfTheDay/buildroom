/**
 * Overlays pinned to points in the scene (lock badges, plane handles, …): world points projected to viewport
 * pixels, followed as the camera moves. `followAnchors` always reports a new set of anchors at once, also an
 * empty one, so an overlay never keeps spots from a state that is gone (a lock badge that stayed after unlocking:
 * the old code skipped the first report when it matched an empty starting key).
 */
import * as THREE from 'three/webgpu';

export interface Anchor { id: string; p: THREE.Vector3 }
export interface Spot { id: string; x: number; y: number }
interface View { camera: THREE.Camera; container: { clientWidth: number; clientHeight: number }; onCamera(fn: () => void): () => void }

/** Pixel spots of the anchors in front of the camera and inside the view. */
export function projectAnchors(anchors: Anchor[], camera: THREE.Camera, w: number, h: number): Spot[] {
  const v = new THREE.Vector3();
  return anchors.flatMap(({ id, p }) => {
    v.copy(p).project(camera);
    if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return [];
    return [{ id, x: Math.round((v.x + 1) / 2 * w), y: Math.round((1 - v.y) / 2 * h) }];
  });
}

/** Reports the anchors' spots now, then whenever the camera moves them. Returns the stop function. */
export function followAnchors(vp: View, anchors: Anchor[], emit: (spots: Spot[]) => void): () => void {
  let last: string | undefined; // nothing reported yet: the first report always goes out
  const update = () => {
    const next = projectAnchors(anchors, vp.camera, vp.container.clientWidth, vp.container.clientHeight);
    const key = next.map((s) => `${s.id}@${s.x},${s.y}`).join(';');
    if (key !== last) { last = key; emit(next); }
  };
  update();
  return vp.onCamera(update);
}
