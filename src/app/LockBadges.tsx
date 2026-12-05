import { useEffect, useState } from 'react';
import * as THREE from 'three/webgpu';
import { Lock } from 'lucide-react';
import { useScene } from '../core/model/store';
import { useVisibility } from '../core/model/visibility';
import { instanceBounds } from '../core/model/bounds';
import { meshes } from '../geometry/client';
import type { Viewport } from '../viewport/viewport';

const MAX = 200;

/** A small lock over each locked copy, so its state shows on the part and not only in the panel. */
export function LockBadges({ vp }: { vp: Viewport }) {
  const build = useScene((s) => s.build);
  const hidden = useVisibility((s) => s.hidden);
  const [spots, setSpots] = useState<{ id: string; x: number; y: number }[]>([]);
  useEffect(() => {
    const anchors = Object.values(build.instances).filter((i) => i.locked && !hidden.has(i.id)).slice(0, MAX).flatMap((i) => {
      const b = instanceBounds(meshes.info(build.parts[i.partId]?.meshId), i.transform);
      return b ? [{ id: i.id, p: new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]) }] : [];
    });
    const v = new THREE.Vector3();
    let last = '';
    const update = () => {
      const w = vp.container.clientWidth, h = vp.container.clientHeight;
      const next = anchors.flatMap(({ id, p }) => {
        v.copy(p).project(vp.camera);
        if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return [];
        return [{ id, x: Math.round((v.x + 1) / 2 * w), y: Math.round((1 - v.y) / 2 * h) }];
      });
      const key = next.map((s) => `${s.x},${s.y}`).join(';');
      if (key !== last) { last = key; setSpots(next); }
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [build, hidden, vp]);
  return <>{spots.map((s) => <span key={s.id} className="vp-lock" style={{ left: s.x, top: s.y }} aria-hidden="true"><Lock /></span>)}</>;
}
