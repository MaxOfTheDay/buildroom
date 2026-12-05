import * as React from 'react';
import { cn } from '@/ui/cn';

export type CubeFace = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

/** Faces in the order they are drawn; each name is what the face shows and the view it picks. */
const FACES: { face: CubeFace; label: string }[] = [
  { face: 'top', label: 'Top' }, { face: 'bottom', label: 'Bottom' },
  { face: 'front', label: 'Front' }, { face: 'back', label: 'Back' },
  { face: 'left', label: 'Left' }, { face: 'right', label: 'Right' },
];

const DRAG_PX = 4;

/**
 * Orientation cube for a 3D view. `rotation` is a CSS `matrix3d(...)` that turns the cube's own frame (x right,
 * y toward the back, z up, mirrored on y for CSS) into screen space, so the cube turns with the camera.
 * A click on a face picks that view; a drag on the cube turns the camera (`onTurn` gets pixel deltas).
 * Faces are buttons (Tab, Enter), named "<Face> view".
 */
export function ViewCube({ rotation, onFace, onTurn, className }: {
  rotation: string; onFace(face: CubeFace): void; onTurn?(dx: number, dy: number): void; className?: string;
}) {
  const drag = React.useRef<{ x: number; y: number; moved: boolean; id: number }>(undefined);
  const dragged = React.useRef(false);                 // the last press turned the camera: its click picks nothing
  const down = (e: React.PointerEvent) => {
    dragged.current = false;
    if (e.button === 0 && onTurn) drag.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!d.moved) { d.moved = true; dragged.current = true; e.currentTarget.setPointerCapture(e.pointerId); }
    d.x = e.clientX; d.y = e.clientY;
    onTurn?.(dx, dy);
  };
  const up = (e: React.PointerEvent) => {
    if (drag.current?.moved && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    drag.current = undefined;
  };
  const click = (face: CubeFace) => () => { if (!dragged.current) onFace(face); };
  return (
    <fieldset aria-label="Views" className={cn('view-cube', className)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="view-cube-body" style={{ '--view-cube-rotation': rotation } as React.CSSProperties}>
        {FACES.map(({ face, label }) => (
          <button key={face} type="button" className="view-cube-face" data-face={face} aria-label={`${label} view`} onClick={click(face)}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
