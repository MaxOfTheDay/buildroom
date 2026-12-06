import { useLayoutEffect, useRef, type CSSProperties } from 'react';

/**
 * A one-line chip next to the pointer that says what a click does here (docs/design-system.md "Picking in the
 * view"): a verb of at most a few words, then one fact (a size, an area). `tone="warn"` when the click would
 * work but give a poor result (a face that may tip, a label over an edge). Never takes the pointer.
 * `x`, `y`: the pointer in the positioned parent's pixels. Near the parent's right edge it sits left of the point
 * instead, so it is never cut off.
 */
export function PointerChip({ x, y, text, detail, tone }: { x: number; y: number; text: string; detail?: string; tone?: 'warn' }) {
  const ref = useRef<HTMLOutputElement>(null);
  useLayoutEffect(() => {
    const el = ref.current, parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    const flip = x + 14 + el.offsetWidth > parent.clientWidth - 8;
    if (flip !== (el.dataset.flip === 'true')) el.dataset.flip = String(flip);
  });
  return (
    <output ref={ref} className="pointer-chip" data-tone={tone} aria-live="polite" style={{ '--x': `${x}px`, '--y': `${y}px` } as CSSProperties}>
      <b>{text}</b>{detail && <span>{detail}</span>}
    </output>
  );
}
