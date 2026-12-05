import { describe, expect, it } from 'vitest';
import { checkRange, formatNumber, parseNumber, stepValue } from '../../src/ui/numeric';

describe('NumberField helpers', () => {
  it('formats without trailing zeros and blanks NaN', () => {
    expect(formatNumber(10, 2)).toBe('10');
    expect(formatNumber(1.23456, 2)).toBe('1.23');
    expect(formatNumber(NaN, 2)).toBe('');
  });
  it('parses decimal comma, spaces and arithmetic', () => {
    expect(parseNumber('12,5')).toBe(12.5);
    expect(parseNumber(' 40 + 2.5 ')).toBe(42.5);
    expect(parseNumber('100/4*2')).toBe(50);
    expect(parseNumber('-(3+2)*2')).toBe(-10);
    expect(parseNumber('.5')).toBe(0.5);
  });
  it('rejects non-numbers', () => {
    for (const t of ['', 'abc', '1+', '2**3', '1/0', '(1', 'alert(1)']) expect(parseNumber(t), t).toBeNull();
  });
  it('steps with modifiers', () => {
    expect(stepValue(5, 1, 1, {})).toBe(6);
    expect(stepValue(5, 1, -1, { shift: true })).toBe(-5);
    expect(stepValue(5, 1, 1, { alt: true })).toBeCloseTo(5.1);
  });
  it('checks range', () => {
    expect(checkRange(5, 0, 10)).toBeNull();
    expect(checkRange(-1, 0)).toBe('Minimum is 0');
    expect(checkRange(11, undefined, 10)).toBe('Maximum is 10');
  });
});
