import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import * as THREE from 'three/webgpu';
import { scene, useScene } from '../core/model/store';
import { previewTargets } from '../core/commands/preview';
import { meshes } from '../geometry/client';
import { instanceBounds, unionBox } from '../core/model/bounds';
import type { Viewport } from '../viewport/viewport';
import { activeViewport } from './ViewportHost';

/**
 * Where the preview on screen happens, against the view: every changed copy as the preview draws it (moved, or with
 * the part's new mesh). `in` = all of it is on screen; `partly` = some runs past the edges; `out` = none is on screen.
 * The camera moves only when asked (Show, F: calm convention 5).
 */
export type PreviewInView = 'in' | 'partly' | 'out';

/** The world box of what the preview changes, as drawn; undefined when it changes nothing in the view. */
export function previewBox(): THREE.Box3 | undefined {
  const { moved, swapped } = previewTargets.getState();
  if (!moved.size && !swapped.size) return undefined;
  const b = scene.getState().build;
  const boxes = Object.values(b.instances).filter((i) => moved.has(i.id) || swapped.has(i.partId)).map((i) => {
    const meshId = swapped.get(i.partId) ?? b.parts[i.partId]?.meshId;
    const t = moved.get(i.id) ?? i.transform;
    return instanceBounds(meshes.info(meshId), Float32Array.from(t));
  }).filter((x) => !!x);
  const u = unionBox(boxes);
  return u ? new THREE.Box3(new THREE.Vector3(...u.min), new THREE.Vector3(...u.max)) : undefined;
}

/** How much of a world box the camera sees (its corners' screen rectangle against the view). */
export function boxInView(camera: THREE.Camera, box: THREE.Box3): PreviewInView {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, behind = 0;
  const v = new THREE.Vector3();
  for (let k = 0; k < 8; k++) {
    v.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).project(camera);
    if (v.z > 1) { behind++; continue; }
    x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
  }
  if (behind === 8) return 'out';
  if (behind === 0 && x0 >= -1 && x1 <= 1 && y0 >= -1 && y1 <= 1) return 'in';
  if (behind === 0 && (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1)) return 'out';
  return 'partly';
}

/** Frame what the preview changes (Show, or F while the preview is not all in view). */
export function showPreview(vp: Viewport | undefined = activeViewport): boolean {
  const b = previewBox();
  if (!vp || !b) return false;
  vp.frameBox(b);
  return true;
}

/** True while a preview is on and not all of it is on screen (F frames it then). */
export function previewNeedsShow(vp: Viewport | undefined = activeViewport): boolean {
  const b = scene.getState().preview && previewBox();
  return !!vp && !!b && boxInView(vp.camera, b) !== 'in';
}

/** The preview's place against the view, following the camera and the preview. */
export function usePreviewInView(): PreviewInView | undefined {
  const preview = useScene((s) => s.preview);
  const targets = useStore(previewTargets);
  const [state, setState] = useState<PreviewInView>();
  useEffect(() => {
    const vp = activeViewport;
    const update = () => {
      const b = preview && !preview.loading ? previewBox() : undefined;
      setState(vp && b ? boxInView(vp.camera, b) : undefined);
    };
    update();
    const off = vp?.onCamera(update);
    return () => { off?.(); };
  }, [preview, targets]);
  return state;
}
