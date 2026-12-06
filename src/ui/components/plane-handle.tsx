import * as React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/tooltip';

/**
 * The handle of a plane in the view (Section view, Cut): a round knob in the axis colour that drags the plane, and a
 * tag with the axis letter and position; a click on the tag swaps it for `editor` to type a value. `pinned` when the
 * plane is off screen and the handle waits at the view's edge (it still drags). `x`, `y`: the spot in the positioned
 * parent's pixels (from `reachableSpot`). Keys on the knob are the caller's (`onKey`).
 */
export function PlaneHandle({ x, y, color, axis, value, detail, tip, label, now, min, max, pinned, flip, onPress, onKey, onHot, editor, ...rest }: {
  x: number; y: number; color: string;
  axis: string; value: string; label: string;
  /** a quieter fact after the position on the tag (Section view: what the cut crosses) */
  detail?: string;
  /** a first tooltip line above "Type a position" */
  tip?: string;
  now: number; min?: number; max?: number;
  pinned?: boolean;
  /** the tag sits left of the knob (no room on its right) */
  flip?: boolean;
  onPress(e: React.PointerEvent): void;
  onKey?(e: React.KeyboardEvent): void;
  /** the knob is hovered (true) or left without a button down (false) */
  onHot?(hot: boolean): void;
  editor(done: () => void): React.ReactNode;
} & { [data: `data-${string}`]: string | boolean | undefined }) {
  const [editing, setEditing] = React.useState(false);
  return (
    <div {...rest} className={`vp-plane-handle${pinned ? ' pinned' : ''}${flip ? ' flip' : ''}`} style={{ left: x, top: y, '--axis': color } as React.CSSProperties}>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a knob dragged along the plane's axis on screen; a range input has no such track */}
      <span role="slider" tabIndex={0} aria-label={label} aria-valuenow={now} aria-valuemin={min} aria-valuemax={max} className="knob"
        onPointerDown={onPress} onKeyDown={onKey} onPointerEnter={() => onHot?.(true)} onPointerLeave={(e) => { if (!e.buttons) onHot?.(false); }} />
      {editing ? editor(() => setEditing(false)) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className="tag" aria-label={`${label}: type a value`} onClick={() => setEditing(true)}><b>{axis}</b> {value}{detail && <span className="detail"> · {detail}</span>}</button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{tip && <>{tip}<br /></>}Type a position</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
