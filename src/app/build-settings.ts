/**
 * Check settings that belong with a build but live outside it (minimum wall in the issues store, spacing and
 * auto-nest options in the Place settings). Saved in project files and autosave, applied on open and restore,
 * so a reopened build is checked the same way.
 */
import type { BuildSettings } from '../io/project';
import { issuesStore, setMinWall } from '../core/issues/store';
import { placeSettings } from '../core/place/settings';

export function currentSettings(): BuildSettings {
  const p = placeSettings.getState();
  return { minWall: issuesStore.getState().minWall, spacing: p.spacing, rotations: p.rotations, voxel: p.voxel };
}

export function applySettings(s: BuildSettings | undefined) {
  if (!s) return;
  if (typeof s.minWall === 'number') setMinWall(s.minWall);
  const p = placeSettings.getState();
  const next = {
    spacing: typeof s.spacing === 'number' && s.spacing >= 0 ? s.spacing : p.spacing,
    rotations: s.rotations === 'all' || s.rotations === 'z-only' || s.rotations === 'none' ? s.rotations : p.rotations,
    voxel: typeof s.voxel === 'number' && s.voxel > 0 ? s.voxel : p.voxel,
  };
  if (next.spacing !== p.spacing || next.rotations !== p.rotations || next.voxel !== p.voxel) placeSettings.setState(next);
}

/** Call `fn` when any of these settings changes. */
export function onSettingsChange(fn: () => void): () => void {
  let prev = JSON.stringify(currentSettings());
  const check = () => { const now = JSON.stringify(currentSettings()); if (now !== prev) { prev = now; fn(); } };
  const a = issuesStore.subscribe(check), b = placeSettings.subscribe(check);
  return () => { a(); b(); };
}
