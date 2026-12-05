/**
 * build.setSettings: change the build's check and placement settings (minimum wall, spacing,
 * auto-nest rotations and grid). One undo step; quick repeats of the same field merge.
 */
import type { BuildSettings, Command } from '../../model/types';
import { edit, settingsFrom } from '../../model/build';
import { registerCommand } from '../registry';

export type SettingsParams = Partial<BuildSettings>;

const LABELS: Record<keyof BuildSettings, [string, string]> = { minWall: ['Minimum wall', ' mm'], spacing: ['Minimum spacing', ' mm'], rotations: ['Auto-nest rotations', ''], voxel: ['Auto-nest grid', ' mm'] };

export const setSettings: Command<SettingsParams> = registerCommand<SettingsParams>({
  id: 'build.setSettings',
  label: 'Change settings',
  palette: 'hidden', // set from the Inspect and Place panels
  stages: ['machine', 'import', 'inspect', 'place', 'validate', 'export'],
  mergeKey: (p) => Object.keys(p).sort().join(','),
  describe: (p, before, after) => {
    const k = Object.keys(p)[0] as keyof BuildSettings | undefined;
    if (!k || Object.keys(p).length > 1) return 'Change settings';
    const [label, unit] = LABELS[k];
    return `${label} ${before.settings[k]}${unit} → ${after.settings[k]}${unit}`;
  },
  isAvailable: () => true,
  async apply(ctx, p) {
    const next = settingsFrom({ ...ctx.build.settings, ...p }, ctx.build.settings);
    const keys = (Object.keys(next) as (keyof BuildSettings)[]).filter((k) => next[k] !== ctx.build.settings[k]);
    if (!keys.length) return [];
    return edit(ctx.build, (d) => { for (const k of keys) (d.settings as Record<string, unknown>)[k] = next[k]; });
  },
});
