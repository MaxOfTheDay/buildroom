/**
 * Place settings: minimum spacing between parts and how the auto-nest may turn and grid parts.
 * They are build data (`build.settings`), changed by the `build.setSettings` command, so they are
 * undoable and saved with the build. The spacing comes from the machine profile when it is known
 * there; otherwise the build's value is used. The default is the spike's test value, a starting
 * point the UI labels as such, not machine data.
 */
import type { BuildSettings, MachineProfile, Rotations } from '../model/types';
import { DEFAULT_SETTINGS } from '../model/build';
import { run, useScene } from '../model/store';

export type { Rotations };
export const DEFAULT_SPACING = DEFAULT_SETTINGS.spacing;

/** Read a place setting of the current build (React). */
export const usePlaceSettings = <T>(sel: (s: BuildSettings) => T): T => useScene((s) => sel(s.build.settings));
/** Change place settings through the command (one undo step; quick repeats merge). */
export const setPlaceSettings = (p: Partial<Pick<BuildSettings, 'spacing' | 'rotations' | 'voxel'>>) => run('build.setSettings', p);

/** The spacing in force and where it came from. */
export function effectiveSpacing(machine: MachineProfile, settings: BuildSettings): { value: number; source: 'machine' | 'user' } {
  const m = machine.defaults.minSpacing;
  return m > 0 ? { value: m, source: 'machine' } : { value: settings.spacing, source: 'user' };
}
