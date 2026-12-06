import { useEffect, useState } from 'react';
import { PanelBottom, PanelLeft, PanelRight } from 'lucide-react';
import { IconButton } from '../ui/components/icon-button';
import { startDrag } from '../ui/pointer-drag';

/**
 * Docked panes (parts column, context panel, issues tray, and any future one) all size the same way: a handle on
 * the edge that faces the viewport drags, arrow keys step 16 px, a double-click resets, Enter hides. The size is
 * Dragging goes through startDrag (src/ui/pointer-drag.ts). The size is
 * remembered per pane and never follows the pane's content (a list inside scrolls). The viewport crops when a pane
 * changes (src/viewport/lens.ts), so no pane needs its own camera handling.
 */
export interface PaneSpec {
  /** Storage key suffix: `buildroom.pane.<id>`. */
  id: string;
  min: number;
  max: number;
  /** 0 = sized by content until the user drags (the part inspector split); double-click returns to it. */
  initial: number;
  /** Names the pane in the handle's accessible label ("Resize the parts list"). */
  label: string;
  /** Starts hidden on the first visit (the issues list: opened on demand). */
  initialHidden?: boolean;
  /**
   * Earlier versions' fixed defaults. A remembered size equal to one is read as "never dragged" and replaced by
   * today's `initial`, so a better default reaches people who already opened the app.
   */
  oldDefaults?: readonly number[];
}

/**
 * A side pane's first size from the window: `share` of its width, kept within [lo, hi] and on the 8 px grid
 * (1280 → 264, 1440 → 288, 1920 → 320 for the parts column). Read once at load; double-click returns to it.
 */
export function sizeForWindow(share: number, lo: number, hi: number, width = typeof window === 'undefined' ? 1440 : window.innerWidth): number {
  return Math.min(hi, Math.max(lo, Math.round((width * share) / 8) * 8));
}
export interface PaneState { size: number; hidden: boolean }

const key = (id: string) => `buildroom.pane.${id}`;
const clamp = (spec: PaneSpec, n: number) => (n === 0 && spec.initial === 0 ? 0 : Math.min(spec.max, Math.max(spec.min, Math.round(n))));

export function loadPane(spec: PaneSpec): PaneState {
  try {
    const v = JSON.parse(localStorage.getItem(key(spec.id)) ?? '') as Partial<PaneState>;
    if (typeof v.size === 'number') return { size: spec.oldDefaults?.includes(v.size) ? spec.initial : clamp(spec, v.size), hidden: !!v.hidden };
  } catch { /* first visit or private mode */ }
  return { size: spec.initial, hidden: !!spec.initialHidden };
}

/** The pane's size and hidden state, remembered. */
export function usePane(spec: PaneSpec) {
  const [state, setState] = useState(() => loadPane(spec));
  useEffect(() => { try { localStorage.setItem(key(spec.id), JSON.stringify(state)); } catch { /* private mode */ } }, [spec.id, state]);
  return [state, setState] as const;
}

/** Which edge of the pane the handle sits on: the one facing the viewport. */
export type PaneEdge = 'left' | 'right' | 'top' | 'bottom';
/** +1 when moving the pointer along +x (left/right) or +y (top/bottom) grows the pane. */
const GROW: Record<PaneEdge, 1 | -1> = { right: 1, bottom: 1, left: -1, top: -1 };
const GROW_KEY: Record<PaneEdge, string> = { right: 'ArrowRight', left: 'ArrowLeft', top: 'ArrowUp', bottom: 'ArrowDown' };
const SHRINK_KEY: Record<PaneEdge, string> = { right: 'ArrowLeft', left: 'ArrowRight', top: 'ArrowDown', bottom: 'ArrowUp' };

export function PaneHandle({ spec, edge, state, set, measure }: {
  spec: PaneSpec; edge: PaneEdge; state: PaneState; set(s: PaneState): void;
  /** The pane's size on screen, for a pane sized by content (size 0): a drag or arrow key starts from there. */
  measure?: () => number;
}) {
  const vertical = edge === 'left' || edge === 'right';
  const current = () => state.size || Math.round(measure?.() ?? spec.min);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const s0 = current();
    // Esc (or a lost pointer) puts the size back
    startDrag(e, {
      cursor: vertical ? 'col-resize' : 'row-resize',
      move: ({ dx, dy }) => set({ size: clamp(spec, s0 + GROW[edge] * (vertical ? dx : dy)), hidden: false }),
      end: ({ cancelled }) => { if (cancelled) set({ size: state.size, hidden: false }); },
    });
  };
  return (
    <div className="pane-handle" data-edge={edge} tabIndex={0}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a focusable window splitter (WAI-ARIA); <hr> takes no focus or value
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'} aria-label={`Resize the ${spec.label} (double-click resets, Enter hides)`}
      aria-valuenow={state.size || undefined} aria-valuemin={spec.min} aria-valuemax={spec.max}
      onPointerDown={onDown} onDoubleClick={() => set({ size: spec.initial, hidden: false })}
      onKeyDown={(e) => {
        if (e.key === GROW_KEY[edge]) set({ size: clamp(spec, current() + 16), hidden: false });
        else if (e.key === SHRINK_KEY[edge]) set({ size: clamp(spec, current() - 16), hidden: false });
        else if (e.key === 'Enter') set({ ...state, hidden: true });
        else return;
        e.preventDefault();
      }} />
  );
}

/** Where the pane sits; its toggle lives in the corner on that outer side, which stays put when it folds. */
export type PaneSide = 'left' | 'right' | 'bottom';
// one bare panel glyph per side, open and folded alike: the pane on screen shows the state, the tooltip says Hide or Show
const ICONS = { left: PanelLeft, right: PanelRight, bottom: PanelBottom } as const;

/**
 * The one fold/unfold control of a pane: the same 28 px ghost IconButton, the same hover, at the same screen spot
 * open and folded (`.pane-toggle`, pinned to the pane's outer top corner; in the folded rail it sits there too).
 */
export function PaneToggle({ spec, side, state, set, disabledReason }: { spec: PaneSpec; side: PaneSide; state: PaneState; set(s: PaneState): void; disabledReason?: string }) {
  const Icon = ICONS[side];
  return (
    <IconButton surface="ghost" className="pane-toggle" data-side={side} label={`${state.hidden ? 'Show' : 'Hide'} the ${spec.label}`}
      tooltipSide={side === 'right' ? 'left' : side === 'left' ? 'right' : 'top'} aria-expanded={!state.hidden} disabledReason={disabledReason}
      icon={<Icon />} onClick={(e) => { e.stopPropagation(); if (!disabledReason) set({ ...state, hidden: !state.hidden }); }} />
  );
}

/**
 * A folded side pane: a 40 px rail holding the same toggle at the same spot. The whole rail is a click target and
 * hovering it highlights the toggle, so folding and unfolding look and feel like one control.
 */
export function PaneRail({ spec, side, state, set, children }: { spec: PaneSpec; side: Exclude<PaneSide, 'bottom'>; state: PaneState; set(s: PaneState): void; children?: React.ReactNode }) {
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- mouse convenience; the toggle inside is the keyboard stop
    <div className="pane-rail" data-side={side} onClick={() => set({ ...state, hidden: false })}>
      <PaneToggle spec={spec} side={side} state={state} set={set} />
      {children}
    </div>
  );
}
