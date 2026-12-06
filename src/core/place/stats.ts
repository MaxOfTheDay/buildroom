/**
 * Build statistics measured in the geometry worker (kept up to date with the placement check):
 * part cross-section per height. Read by the technology module's metrics and the Place panel.
 */
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Build } from '../model/types';

export interface BuildStats {
  /** cross-section area (mm²) per slice of `step` mm, from Z = 0 up, and the same split by part id; measured for `build` */
  crossSection?: { step: number; areas: Float32Array; groups?: Record<string, Float32Array>; build: Readonly<Build> };
}
export const statsStore = createStore<BuildStats>()(() => ({}));
export const useStats = <T>(sel: (s: BuildStats) => T): T => useStore(statsStore, sel);
