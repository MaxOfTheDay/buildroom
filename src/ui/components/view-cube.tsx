import * as React from 'react';
import { cn } from '@/ui/cn';
import { startDrag } from '@/ui/pointer-drag';

export type CubeFace = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

/** Faces in the order they are drawn; each name is what the face shows and the view it picks. */
const FACES: { face: CubeFace; label: string }[] = [
  { face: 'top', label: 'Top' }, { face: 'bottom', label: 'Bottom' },
  { face: 'front', label: 'Front' }, { face: 'back', label: 'Back' },
  { face: 'left', label: 'Left' }, { face: 'right', label: 'Right' },
];

/**
 * Orientation cube for a 3D view. `rotation` is a CSS `matrix3d(...)` that turns the cube's own frame (x right,
 * y toward the back, z up, mirrored on y for CSS) into screen space, so the cube turns with the camera.
 * A click on a face picks that view; a drag on the cube turns the camera (`onTurn` gets pixel deltas).
 * Faces are buttons (Tab, Enter), named "<Face> view".
 */
export function ViewCube({ rotation, onFace, onTurn, className }: {
  rotation: string; onFace(face: CubeFace): void; onTurn?(dx: number, dy: number): void; className?: string;
}) {
  // a press is followed with startDrag: a drag turns the camera, a press that stays put picks the face it began on
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const face = (e.target as Element).closest<HTMLElement>('[data-face]')?.dataset.face as CubeFace | undefined;
    let x = 0, y = 0;
    startDrag(e, {
      move: ({ dx, dy, dragged }) => { if (!dragged || !onTurn) return; onTurn(dx - x, dy - y); x = dx; y = dy; },
      end: ({ dragged, cancelled, dismissed }) => { if (!dragged && !cancelled && !dismissed && face) onFace(face); },
    });
  };
  // keyboard activation (Enter/Space gives a click with detail 0); pointer clicks are handled by the press above
  const key = (face: CubeFace) => (e: React.MouseEvent) => { if (e.detail === 0) onFace(face); };
  return (
    <fieldset aria-label="Views" className={cn('view-cube', className)} onPointerDown={down}>
      <div className="view-cube-body" style={{ '--view-cube-rotation': rotation } as React.CSSProperties}>
        {FACES.map(({ face, label }) => (
          <button key={face} type="button" className="view-cube-face" data-face={face} aria-label={`${label} view`} onClick={key(face)}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
