import type { ComponentProps } from 'react';
import { NumberField } from '../ui/components/number-field';
import { useSettings } from '../core/settings';
import { fromDisplay, lengthDigits, toDisplay } from '../core/units';

/** A step of `mm` millimetres as a round inch step (1-2-5 series): 1 mm → 0.05 in, 0.1 mm → 0.005 in. */
export function inchStep(mm: number): number {
  const raw = mm / 25.4, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return +((m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p).toPrecision(1);
}

/**
 * NumberField for a length: value, min, max and step are millimetres; it shows and takes the
 * display units from Settings and always commits millimetres.
 */
export function LengthField({ value, onCommit, min, max, step = 1, digits = 2, showUnit = true, ...rest }: Omit<ComponentProps<typeof NumberField>, 'unit'> & {
  /** false: the unit is shown once on the row (AxisFields with `useLengthUnit()`). */
  showUnit?: boolean;
}) {
  const u = useSettings((s) => s.displayUnits);
  const conv = (v: number | undefined) => (v === undefined ? undefined : toDisplay(v, u));
  return (
    <NumberField {...rest} unit={showUnit ? u : undefined} value={toDisplay(value, u)} min={conv(min)} max={conv(max)} digits={lengthDigits(digits, u)}
      step={u === 'in' ? inchStep(step) : step} onCommit={(v) => onCommit(fromDisplay(v, u))} />
  );
}

/** The length unit fields show now (Settings), for a row label such as AxisFields. */
export const useLengthUnit = () => useSettings((s) => s.displayUnits);
