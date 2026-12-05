/**
 * Place settings (UI state, not build data): minimum spacing between parts and how the
 * auto-nest may turn parts. The spacing comes from the machine profile when it is known
 * there; otherwise the user's value is used. The default is the spike's test value, a
 * starting point the UI labels as such, not machine data.
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { MachineProfile } from '../model/types';

export type Rotations = 'all' | 'z-only' | 'none';
export interface PlaceSettings {
  spacing: number;                   // mm, user value
  rotations: Rotations;              // what auto-nest may do to orientation
  voxel: number;                     // mm, auto-nest grid
}

export const DEFAULT_SPACING = 3;
export const placeSettings = createStore<PlaceSettings>()(() => ({ spacing: DEFAULT_SPACING, rotations: 'all', voxel: 3 }));
export const usePlaceSettings = <T>(sel: (s: PlaceSettings) => T): T => useStore(placeSettings, sel);

/** The spacing in force and where it came from. */
export function effectiveSpacing(machine: MachineProfile): { value: number; source: 'machine' | 'user' } {
  const m = machine.defaults.minSpacing;
  return m > 0 ? { value: m, source: 'machine' } : { value: placeSettings.getState().spacing, source: 'user' };
}
