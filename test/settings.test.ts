import { describe, expect, it, beforeEach } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings, resetSettings, setSetting, settings } from '../src/core/settings';

describe('app settings', () => {
  beforeEach(() => resetSettings());

  it('falls back to defaults for missing, unknown or invalid entries', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('x')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ navigation: 'maya', displayUnits: 'in', viewportQuality: 3, extra: true }))
      .toEqual({ ...DEFAULT_SETTINGS, displayUnits: 'in' });
    expect(parseSettings({ defaultMachineId: '' }).defaultMachineId).toBeNull();
    expect(parseSettings({ defaultMachineId: 'hp-mjf-5200' }).defaultMachineId).toBe('hp-mjf-5200');
  });

  it('changes one value and refuses invalid ones', () => {
    setSetting('navigation', 'blender');
    expect(settings.getState().navigation).toBe('blender');
    expect(() => setSetting('viewportQuality', 'ultra' as never)).toThrow();
    expect(settings.getState().viewportQuality).toBe('auto');
  });
});
