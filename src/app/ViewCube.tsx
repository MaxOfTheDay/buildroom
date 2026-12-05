import { useEffect, useState } from 'react';
import * as THREE from 'three/webgpu';
import type { Viewport } from '../viewport/viewport';
import { ViewCube as Cube, type CubeFace } from '../ui/components/view-cube';
import { runAction } from './actions';

// CSS has y down; the cube's body uses the scene frame mirrored on y, so the camera turn is conjugated by the mirror
const MIRROR = new THREE.Matrix4().makeScale(1, -1, 1);
const DEG_PER_PX = 0.5;

/** The view cube in the viewport corner: turns with the camera, a face picks that view, a drag turns the camera. */
export function ViewCube({ vp }: { vp: Viewport }) {
  const [rotation, setRotation] = useState('none');
  useEffect(() => {
    const m = new THREE.Matrix4();
    const update = () => {
      m.makeRotationFromQuaternion(vp.camera.quaternion).invert().premultiply(MIRROR).multiply(MIRROR);
      setRotation(`matrix3d(${m.elements.map((v) => (Math.abs(v) < 1e-6 ? 0 : v).toFixed(5)).join(',')})`);
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [vp]);
  return <Cube className="vp-cube" rotation={rotation} onFace={(f: CubeFace) => runAction(`view.${f}`)}
    onTurn={(dx, dy) => vp.orbitBy(-dx * DEG_PER_PX, -dy * DEG_PER_PX)} />;
}
