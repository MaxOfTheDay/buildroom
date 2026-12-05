import { useEffect, useState } from 'react';
import * as THREE from 'three/webgpu';
import type { CameraView, Viewport } from '../viewport/viewport';
import { VP } from '../viewport/colors';

type Axis = { key: 'X' | 'Y' | 'Z'; color: string; view: CameraView; tip: string; x: number; y: number; depth: number };
const AXES = [
  { key: 'X', dir: new THREE.Vector3(1, 0, 0), color: VP.axisX, view: 'right', tip: 'Right view (from +X)' },
  { key: 'Y', dir: new THREE.Vector3(0, 1, 0), color: VP.axisY, view: 'front', tip: 'Front view (from −Y)' },
  { key: 'Z', dir: new THREE.Vector3(0, 0, 1), color: VP.axisZ, view: 'top', tip: 'Top view (Z is the build direction)' },
] as const;
const R = 26, C = 38;

/** Orientation indicator in the viewport corner; each axis end picks a standard view. */
export function ViewTriad({ vp, onView }: { vp: Viewport; onView(v: CameraView): void }) {
  const [axes, setAxes] = useState<Axis[]>([]);
  useEffect(() => {
    const q = new THREE.Quaternion();
    let last = '';
    const update = () => {
      q.copy(vp.camera.quaternion).invert();
      const next = AXES.map((a) => {
        const v = a.dir.clone().applyQuaternion(q);
        return { key: a.key, color: a.color, view: a.view as CameraView, tip: a.tip, x: C + v.x * R, y: C - v.y * R, depth: v.z };
      });
      const key = next.map((a) => `${a.x.toFixed(1)},${a.y.toFixed(1)}`).join(';');
      if (key !== last) { last = key; setAxes(next); }
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [vp]);
  // far axes first, so the near ones draw on top
  const sorted = [...axes].sort((a, b) => a.depth - b.depth);
  return (
    <svg className="vp-triad" width={C * 2} height={C * 2} viewBox={`0 0 ${C * 2} ${C * 2}`} role="group" aria-label="Orientation and views">
      {sorted.map((a) => (
        <g key={a.key}>
          <line x1={C} y1={C} x2={a.x} y2={a.y} stroke={a.color} strokeWidth={2} strokeLinecap="round" opacity={a.depth < -0.2 ? 0.45 : 1} />
          <g role="button" tabIndex={0} aria-label={a.tip} className="vp-triad-end" onClick={() => onView(a.view)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onView(a.view); } }}>
            <title>{a.tip}</title>
            <circle cx={a.x} cy={a.y} r={7} fill={a.color} opacity={a.depth < -0.2 ? 0.55 : 1} />
            <text x={a.x} y={a.y + 3.5} textAnchor="middle" fontSize={9} fontWeight={700} fill="#14171c">{a.key}</text>
          </g>
        </g>
      ))}
    </svg>
  );
}
