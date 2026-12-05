import { useEffect, useState } from 'react';

/**
 * Numeric input that commits on Enter or blur (one command per edit, not per keystroke).
 * Escape restores the current value. Arrow keys step by `step` (Shift: ×10).
 */
export function NumberField({ value, onCommit, step = 1, digits = 2, label, disabled, min }: {
  value: number; onCommit(v: number): void; step?: number; digits?: number; label: string; disabled?: boolean; min?: number;
}) {
  const shown = Number.isFinite(value) ? String(+value.toFixed(digits)) : '';
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(shown); }, [shown, focused]);
  const commit = (t: string) => {
    const v = Number(t.replace(',', '.'));
    if (t.trim() === '' || !Number.isFinite(v) || (min !== undefined && v < min)) { setText(shown); return; }
    if (+v.toFixed(digits) !== +value.toFixed(digits)) onCommit(v);
  };
  return (
    <input className="num" aria-label={label} inputMode="decimal" value={text} disabled={disabled}
      onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
      onBlur={() => { setFocused(false); commit(text); }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { commit(text); e.currentTarget.blur(); }
        else if (e.key === 'Escape') { setText(shown); e.currentTarget.blur(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const v = (Number(text) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
          setText(String(+v.toFixed(digits))); commit(String(v));
        }
      }} />
  );
}
