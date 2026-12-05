import { produceWithPatches, enablePatches, type Draft } from 'immer';
import type { Build, BuildSettings, Patch, Vec3, Mat4 } from './types';

enablePatches();

let seq = 0;
/** Short, unique-enough ids for this session (files carry their own ids on export). */
export const newId = (prefix: string): string => `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const DEFAULT_SETTINGS: Readonly<BuildSettings> = { minWall: 0.8, spacing: 3, rotations: 'all', voxel: 3 };

/** Settings from a saved file or an old build: known, valid values kept, the rest defaults. */
export function settingsFrom(s: Partial<BuildSettings> | undefined, base: BuildSettings = DEFAULT_SETTINGS): BuildSettings {
  const ok = (v: unknown, min: number) => typeof v === 'number' && Number.isFinite(v) && v > min;
  return {
    minWall: ok(s?.minWall, 0) ? s!.minWall! : base.minWall,
    spacing: ok(s?.spacing, -1e-9) ? s!.spacing! : base.spacing,
    rotations: s?.rotations === 'all' || s?.rotations === 'z-only' || s?.rotations === 'none' ? s.rotations : base.rotations,
    voxel: ok(s?.voxel, 0) ? s!.voxel! : base.voxel,
  };
}

export function emptyBuild(machineId: string, technology: Build['technology']): Build {
  return { id: newId('build'), name: 'Untitled build', machineId, materialId: '', technology, machineOverrides: {}, settings: { ...DEFAULT_SETTINGS }, parts: {}, instances: {}, supports: {} };
}

/** Run a recipe against a build and return only the forward patches (commands use this). */
export function edit(build: Readonly<Build>, recipe: (draft: Draft<Build>) => void): Patch[] {
  const [, patches] = produceWithPatches(build as Build, recipe);
  return patches;
}

export const identity = (): Mat4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export const translation = (t: Vec3): Mat4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]);
