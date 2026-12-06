/** Pure helpers behind NumberField, kept apart so they are unit-tested without a DOM. */

/** Text shown for a value: rounded to `digits`, no trailing zeros; empty for NaN (e.g. mixed selection). */
export function formatNumber(value: number, digits: number): string {
  return Number.isFinite(value) ? String(+value.toFixed(digits)) : '';
}

/**
 * Parses what the user typed. Accepts a decimal comma, spaces and simple arithmetic
 * (`12.5*2`, `100/3`, `40+2.5`) so values can be computed in place. Returns null when not a number.
 */
export function parseNumber(text: string): number | null {
  const t = text.replace(/,/g, '.').replace(/\s+/g, '');
  if (t === '' || !/^[-+*/().\d]+$/.test(t)) return null;
  const v = evaluate(t);
  return v !== null && Number.isFinite(v) ? v : null;
}

/** Tiny recursive-descent evaluator for + - * / and parentheses (no eval). */
function evaluate(src: string): number | null {
  let i = 0;
  const num = (): number | null => {
    if (src[i] === '(') { i++; const v = sum(); if (src[i] !== ')') return null; i++; return v; }
    if (src[i] === '-' || src[i] === '+') { const neg = src[i++] === '-'; const v = num(); return v === null ? null : neg ? -v : v; }
    const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number | null => {
    let v = num();
    while (v !== null && (src[i] === '*' || src[i] === '/')) { const op = src[i++]; const r = num(); if (r === null) return null; v = op === '*' ? v * r : v / r; }
    return v;
  };
  const sum = (): number | null => {
    let v = product();
    while (v !== null && (src[i] === '+' || src[i] === '-')) { const op = src[i++]; const r = product(); if (r === null) return null; v = op === '+' ? v + r : v - r; }
    return v;
  };
  const v = sum();
  return i === src.length ? v : null;
}

/** Arrow-key step: Shift ×10, Alt ×0.1. */
export function stepValue(value: number, step: number, dir: number, mods: { shift?: boolean; alt?: boolean }): number {
  const k = mods.shift ? 10 : mods.alt ? 0.1 : 1;
  return value + dir * step * k;
}

/** Range check: null when inside [min, max], otherwise a short message for the field. */
/** `v` brought into [min, max] (either may be missing). */
export const clampRange = (v: number, min?: number, max?: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));

export function checkRange(v: number, min?: number, max?: number): string | null {
  if (min !== undefined && v < min) return `Minimum is ${min}`;
  if (max !== undefined && v > max) return `Maximum is ${max}`;
  return null;
}
