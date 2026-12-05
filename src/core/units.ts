/**
 * Lengths as the person sees them. The model is millimetres (CLAUDE.md §1.5); only text and number
 * fields convert, using the display units from Settings. Inches get two more decimals than millimetres.
 */
import { settings, type LengthUnit } from './settings';

export const MM_PER_IN = 25.4;
export const displayUnit = (): LengthUnit => settings.getState().displayUnits;

export const toDisplay = (mm: number, u: LengthUnit = displayUnit()) => (u === 'in' ? mm / MM_PER_IN : mm);
export const fromDisplay = (v: number, u: LengthUnit = displayUnit()) => (u === 'in' ? v * MM_PER_IN : v);
/** Decimals for a length shown in `u`, given the decimals it would have in millimetres. */
export const lengthDigits = (mmDigits: number, u: LengthUnit = displayUnit()) => (u === 'in' ? mmDigits + 2 : mmDigits);

/** Number only, rounded, no trailing zeros: `fmtLen(12.7)` → "12.7" or "0.5". */
export function fmtLen(mm: number, mmDigits = 1, u: LengthUnit = displayUnit()): string {
  return String(+toDisplay(mm, u).toFixed(lengthDigits(mmDigits, u)));
}
/** With the unit: "12.7 mm" / "0.5 in". */
export const fmtLength = (mm: number, mmDigits = 1, u: LengthUnit = displayUnit()) => `${fmtLen(mm, mmDigits, u)} ${u}`;
/** Several lengths with one unit: "120 × 80 × 40 mm". */
export const fmtLengths = (mm: number[], mmDigits = 1, u: LengthUnit = displayUnit()) => `${mm.map((v) => fmtLen(v, mmDigits, u)).join(' × ')} ${u}`;
/** Areas: cm² in metric, in² in imperial. */
export function fmtArea(mm2: number, digits = 1, u: LengthUnit = displayUnit()): string {
  return u === 'in' ? `${+(mm2 / MM_PER_IN ** 2).toFixed(digits)} in²` : `${+(mm2 / 100).toFixed(digits)} cm²`;
}
/** Volumes: cm³ in metric, in³ in imperial. */
export function fmtVolume(mm3: number, digits = 1, u: LengthUnit = displayUnit()): string {
  return u === 'in' ? `${+(mm3 / MM_PER_IN ** 3).toFixed(digits)} in³` : `${+(mm3 / 1000).toFixed(digits)} cm³`;
}

/** A technology metric's value and unit in display units (metrics come in mm, cm² and cm³). */
export function metricText(m: { value: number; unit: string; digits?: number }, u: LengthUnit = displayUnit()): string {
  const num = (v: number, d: number) => v.toLocaleString(undefined, { maximumFractionDigits: d });
  const d = m.digits ?? 0;
  if (u === 'in' && m.unit === 'mm') return `${num(m.value / MM_PER_IN, d + 1)} in`;
  if (u === 'in' && m.unit === 'cm²') return `${num(m.value * 100 / MM_PER_IN ** 2, d)} in²`;
  if (u === 'in' && m.unit === 'cm³') return `${num(m.value * 1000 / MM_PER_IN ** 3, d)} in³`;
  return `${num(m.value, d)}${m.unit && ` ${m.unit}`}`;
}
