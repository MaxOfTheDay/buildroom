import type { DragInfo, Interaction } from '../viewport/interaction';
import { SNAP } from '../viewport/interaction';
import { fmtLength } from '../core/units';
import { setPickChip } from './pick-chip';
import { IS_MAC } from '../ui/shortcut';

const signed = (mm: number) => `${mm > 0.0005 ? '+' : ''}${fmtLength(Math.abs(mm) < 0.0005 ? 0 : mm)}`;

/**
 * The chip next to the pointer while a move or turn drags (gizmo or the part itself): how far since the press, on the
 * axes the drag can change ("ΔX +12.0 mm", "Z 90°"), and the step it snaps to, or which key snaps.
 */
export function dragReadout(d: DragInfo): { text: string; detail: string } {
  const step = d.snap ? (d.kind === 'turn' ? `${SNAP.turn[d.snap]}° steps` : `${fmtLength(SNAP.move[d.snap], 0)} steps`) : `${IS_MAC ? '⌘' : 'Ctrl'} snaps`;
  if (d.kind === 'turn') return { text: `${d.axis || 'Turn'} ${Math.round(d.degrees * 10) / 10}°`, detail: step };
  const axes = ['X', 'Y', 'Z'].filter((a) => d.axis.includes(a));
  return { text: axes.map((a) => `Δ${a} ${signed(d.delta['XYZ'.indexOf(a)])}`).join(' · '), detail: step };
}

/** Shows the readout while any drag of the interaction runs; clears it at the end. */
export function bindDragReadout(inter: Interaction): () => void {
  let shown = false;
  const off = inter.onDrag((d) => {
    if (!d) { if (shown) setPickChip(undefined); shown = false; return; }
    shown = true;
    setPickChip({ x: d.x, y: d.y, ...dragReadout(d) });
  });
  return () => { off(); if (shown) setPickChip(undefined); };
}
