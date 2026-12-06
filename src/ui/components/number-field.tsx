import * as React from 'react';
import { cn } from '@/ui/cn';
import { checkRange, formatNumber, parseNumber, stepValue } from '@/ui/numeric';

/**
 * Numeric input for dense panels (Carbon number-input guidance, without stepper buttons).
 * - Commits on Enter or blur: one command per edit, never per keystroke.
 * - Escape restores the current value. ↑/↓ step by `step` (Shift ×10, Alt ×0.1) and commit.
 * - Accepts a decimal comma and simple arithmetic (`120/3`).
 * - Invalid input (not a number, out of range) marks the field and keeps the text on Enter; blur reverts it.
 * - NaN value shows the placeholder (e.g. "Mixed" for a multi-selection).
 * - Right-aligned tabular figures, unit shown inside the field (or once on the row, with an axis `prefix` inside).
 */
export function NumberField({
  value, onCommit, label, unit, prefix, step = 1, digits = 2, min, max, disabled, placeholder, size = 'default', className, id,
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
  placeholder?: string;
  size?: 'default' | 'sm';
  className?: string;
  id?: string;
}) {
  const shown = formatNumber(value, digits);
  const [text, setText] = React.useState(shown);
  const [focused, setFocused] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const handled = React.useRef(false); // Enter/Escape already handled: the blur that follows must not commit again
  React.useEffect(() => { if (!focused) { setText(shown); setError(null); } }, [shown, focused]);

  /** Returns true when the text was accepted (committed or unchanged). */
  const commit = (t: string): boolean => {
    const v = parseNumber(t);
    const problem = v === null ? 'Enter a number' : checkRange(v, min, max);
    if (problem || v === null) { setError(problem); return false; }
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
      className={cn(
        'group/nf relative flex w-full min-w-0 items-center rounded-md border border-input bg-field transition-[color,box-shadow]',
        'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
        'has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-destructive/20',
        'has-[:disabled]:opacity-50',
        size === 'sm' ? 'h-7' : 'h-8',
        className,
      )}
      title={error ?? undefined}
    >
      {prefix && <span aria-hidden className="pointer-events-none pl-2 text-xs font-medium text-muted-foreground">{prefix}</span>}
      <input
        id={id}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        className="h-full w-full min-w-0 bg-transparent px-2 text-right text-sm tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        onFocus={(e) => { setFocused(true); handled.current = false; e.currentTarget.select(); }}
        onBlur={() => { setFocused(false); if (!handled.current && !commit(text)) revert(); handled.current = false; }}
        onChange={(e) => { setText(e.target.value); if (error) setError(null); }}
        onKeyDown={(e) => {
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
      {unit && <span aria-hidden className="pointer-events-none pr-2 text-xs text-muted-foreground">{unit}</span>}
    </div>
  );
}
