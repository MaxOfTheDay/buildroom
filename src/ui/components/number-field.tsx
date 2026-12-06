import * as React from 'react';
import { cn } from '@/ui/cn';
import { clampRange, formatNumber, parseNumber, stepValue } from '@/ui/numeric';
import { startDrag } from '@/ui/pointer-drag';

/** Pixels of horizontal drag on the prefix per `step` (scrubbing). */
export const SCRUB_PX = 4;

/**
 * Numeric input for dense panels (Carbon number-input guidance, without stepper buttons).
 * - Commits on Enter or blur: one command per edit, never per keystroke.
 * - Escape restores the current value. ↑/↓ step by `step` (Shift ×10, Alt ×0.1) and commit.
 * - Accepts a decimal comma and simple arithmetic (`120/3`).
 * - A number out of range is clamped to `min`/`max` and committed, so the field always shows what is used.
 * - Text that is not a number marks the field and keeps the text on Enter; blur reverts it.
 * - NaN value shows the placeholder (e.g. "Mixed" for a multi-selection).
 * - Right-aligned tabular figures, unit shown inside the field (or once on the row, with an axis `prefix` inside).
 * - Looks: the shared `.ui-control` (theme.css; docs/design-system.md "Inputs"): quiet fill at rest, border on hover,
 *   sunken + accent while editing, red when invalid, bare value when `readOnly`.
 * - Fitting: at rest, a value too wide for the field drops decimals until it fits (-126.39 shows -126.4 in a narrow
 *   axis field); the full value is in the tooltip and comes back while editing or scrubbing.
 * - Scrubbing: dragging sideways on the `prefix` changes the value by `step` per 4 px (Shift ×10, Alt ×0.1) and
 *   commits once on release; Esc or a cancelled press puts the value back. ↑/↓ do the same from the keyboard.
 */
export function NumberField({
  value, onCommit, label, unit, prefix, step = 1, digits = 2, min, max, disabled, readOnly, placeholder, size = 'row', className, id,
}: {
  value: number;
  onCommit(v: number): void;
  /** Accessible name; required because dense panels often label fields with a column header. */
  label: string;
  unit?: string;
  /** A short tag before the value, e.g. the axis letter in AxisFields (the unit then goes on the row's label). */
  prefix?: string;
  step?: number;
  digits?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  /** Shows the value only (selectable, focusable, no editing). */
  readOnly?: boolean;
  placeholder?: string;
  /** `row` (--size-row) everywhere; `lg` (--size-control) only in dialogs. */
  size?: 'row' | 'lg';
  className?: string;
  id?: string;
}) {
  const shown = formatNumber(value, digits);
  const [text, setText] = React.useState(shown);
  const [focused, setFocused] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const handled = React.useRef(false); // Enter/Escape already handled: the blur that follows must not commit again
  const [scrubbing, setScrubbing] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { if (!focused && !scrubbing) { setText(shown); setError(null); } }, [shown, focused, scrubbing]);

  // Fitting: how many decimals the resting value drops to fit the field's width (0 = all shown). Counted per value
  // and width, so a new value or a resized field starts again from all decimals.
  const [width, setWidth] = React.useState(0);
  React.useEffect(() => {
    const el = inputRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fitKey = `${shown}|${width}`;
  const [fitState, setFitState] = React.useState({ key: fitKey, n: 0 });
  const fit = fitState.key === fitKey ? fitState.n : 0;
  const resting = !focused && !scrubbing && !error && Number.isFinite(value);
  React.useLayoutEffect(() => {
    const el = inputRef.current; // measured: the value overflows its field
    if (el && resting && fit < digits && el.scrollWidth > el.clientWidth) setFitState({ key: fitKey, n: fit + 1 });
  }, [fit, fitKey, resting, digits]);
  const trimmed = resting && fit > 0;

  /** Returns true when the text was accepted (committed or unchanged). */
  const commit = (t: string): boolean => {
    const typed = parseNumber(t);
    if (typed === null) { setError('Enter a number'); return false; }
    const v = clampRange(typed, min, max);
    setError(null);
    const rounded = +v.toFixed(digits);
    setText(formatNumber(rounded, digits));
    if (!Number.isFinite(value) || rounded !== +value.toFixed(digits)) onCommit(rounded);
    return true;
  };
  const revert = () => { setText(shown); setError(null); };

  return (
    <div
      data-slot="number-field"
      data-size={size === 'lg' ? 'lg' : undefined}
      className={cn('ui-control', className)}
      title={error ?? (trimmed ? shown : undefined)}
    >
      {prefix && (
        <span
          aria-hidden
          data-scrub={disabled || readOnly ? undefined : ''}
          className="ui-control-affix pl-2 font-medium"
          onPointerDown={disabled || readOnly ? undefined : (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const base = parseNumber(text) ?? (Number.isFinite(value) ? value : 0);
            let latest = text;
            setScrubbing(true);
            startDrag(e, {
              cursor: 'ew-resize',
              move: ({ dx, dragged, event }) => {
                if (!dragged) return;
                const steps = Math.round(dx / SCRUB_PX);
                let v = stepValue(base, step, steps, { shift: event.shiftKey, alt: event.altKey });
                if (min !== undefined) v = Math.max(min, v);
                if (max !== undefined) v = Math.min(max, v);
                latest = formatNumber(+v.toFixed(digits), digits);
                setText(latest);
              },
              end: ({ dragged, cancelled }) => {
                setScrubbing(false);
                if (!dragged) { inputRef.current?.focus(); return; }
                if (cancelled || !commit(latest)) revert();
              },
            });
          }}
        >{prefix}</span>
      )}
      <input
        ref={inputRef}
        id={id}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={trimmed ? formatNumber(value, digits - fit) : text}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        className="h-full w-full min-w-0 bg-transparent px-2 text-right tabular-nums outline-none disabled:cursor-not-allowed"
        onFocus={(e) => { setFocused(true); handled.current = false; e.currentTarget.value = text; e.currentTarget.select(); }}
        onBlur={() => { setFocused(false); if (!handled.current && !commit(text)) revert(); handled.current = false; }}
        onChange={(e) => { setText(e.target.value); if (error) setError(null); }}
        onKeyDown={(e) => {
          if (readOnly) return;
          if (e.key === 'Enter') { if (commit(text)) { handled.current = true; e.currentTarget.blur(); } }
          else if (e.key === 'Escape') { revert(); handled.current = true; e.currentTarget.blur(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const base = parseNumber(text) ?? (Number.isFinite(value) ? value : 0);
            const next = stepValue(base, step, e.key === 'ArrowUp' ? 1 : -1, { shift: e.shiftKey, alt: e.altKey });
            commit(String(+next.toFixed(digits)));
          }
        }}
      />
      {unit && <span aria-hidden className="ui-control-affix pr-2">{unit}</span>}
    </div>
  );
}
