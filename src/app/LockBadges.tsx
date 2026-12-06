import { useEffect, useState } from 'react';
import * as THREE from 'three/webgpu';
import { Lock } from 'lucide-react';
import { useScene } from '../core/model/store';
import { useVisibility } from '../core/model/visibility';
import { instanceBounds } from '../core/model/bounds';
import { meshes } from '../geometry/client';
import type { Viewport } from '../viewport/viewport';
import { followAnchors, type Spot } from '../viewport/anchors';

const MAX = 200;

/** A small lock over each locked copy, so its state shows on the part and not only in the panel. */
export function LockBadges({ vp }: { vp: Viewport }) {
  const build = useScene((s) => s.build);
  const hidden = useVisibility((s) => s.hidden);
  const [spots, setSpots] = useState<Spot[]>([]);
  useEffect(() => {
    const anchors = Object.values(build.instances).filter((i) => i.locked && !hidden.has(i.id)).slice(0, MAX).flatMap((i) => {
      const b = instanceBounds(meshes.info(build.parts[i.partId]?.meshId), i.transform);
      return b ? [{ id: i.id, p: new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]) }] : [];
    });
    return followAnchors(vp, anchors, setSpots);
  }, [build, hidden, vp]);
  return <>{spots.map((s) => <span key={s.id} className="vp-lock" style={{ left: s.x, top: s.y }} aria-hidden="true"><Lock /></span>)}</>;
}
