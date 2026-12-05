import { describe, expect, it } from 'vitest';
import { fmtArea, fmtLength, fmtLengths, fmtVolume, fromDisplay, metricText, toDisplay } from '../src/core/units';
import { inchStep } from '../src/app/LengthField';

describe('display units', () => {
  it('formats millimetre values in mm or inches', () => {
    expect(fmtLength(12.7, 1, 'mm')).toBe('12.7 mm');
    expect(fmtLength(12.7, 1, 'in')).toBe('0.5 in');
    expect(fmtLengths([340, 340, 600], 1, 'in')).toBe('13.386 × 13.386 × 23.622 in');
    expect(fmtArea(645.16, 1, 'in')).toBe('1 in²');
    expect(fmtArea(1000, 1, 'mm')).toBe('10 cm²');
    expect(fmtVolume(16387.064, 1, 'in')).toBe('1 in³');
  });

  it('round-trips through the field', () => {
    expect(fromDisplay(toDisplay(33.3, 'in'), 'in')).toBeCloseTo(33.3, 9);
    expect(fromDisplay(2, 'in')).toBe(50.8);
  });

  it('converts technology metrics', () => {
    expect(metricText({ value: 254, unit: 'mm', digits: 0 }, 'in')).toBe('10 in');
    expect(metricText({ value: 12.5, unit: '%', digits: 1 }, 'in')).toBe('12.5 %');
    expect(metricText({ value: 3, unit: '', digits: 0 }, 'mm')).toBe('3');
  });

  it('turns millimetre steps into round inch steps', () => {
    expect(inchStep(1)).toBe(0.05);
    expect(inchStep(0.1)).toBe(0.005);
    expect(inchStep(0.5)).toBe(0.02);
    expect(inchStep(10)).toBe(0.5);
  });
});
