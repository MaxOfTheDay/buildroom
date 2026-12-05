import type { Command } from '../../model/types';
import { edit } from '../../model/build';
import { registerCommand } from '../registry';

/** Names the build (top bar). Used as the 3MF title and for export file names. */
export const renameBuild: Command<{ name: string }> = registerCommand({
  id: 'build.rename',
  palette: 'hidden',
  label: 'Rename build',
  describe: (_p, _b, after) => `Rename to ${after.name}`,
  stages: ['import', 'inspect', 'place', 'validate', 'export'],
  isAvailable: () => true,
  async apply(ctx, { name }) {
    const n = name.trim().slice(0, 80);
    if (!n || n === ctx.build.name) return [];
    return edit(ctx.build, (d) => { d.name = n; });
  },
});
