import type { Command } from '../../model/types';
import { edit, newId, translation } from '../../model/build';
import { registerCommand } from '../registry';
import { boxMesh, meshes } from '../../../geometry/client';

/** Adds a 40 × 30 × 20 mm box. Development aid for checking commands and the viewport. */
export const addTestBox: Command<{ at: [number, number, number] }> = registerCommand({
  id: 'debug.addTestBox',
  palette: 'hidden',
  label: 'Add test box',
  stages: ['import', 'place'],
  isAvailable: () => true,
  defaultParams: (ctx) => ({ at: [Object.keys(ctx.build.instances).length * 50, 0, 0] }),
  async apply(ctx, { at }) {
    const meshId = newId('mesh');
    meshes.addMesh(meshId, boxMesh(40, 30, 20));
    const partId = newId('part'), instId = newId('inst');
    return edit(ctx.build, (d) => {
      d.parts[partId] = { id: partId, name: 'Test box', source: { fileName: 'test-box', format: 'stl' }, unitsDetected: 'mm', meshId, quantity: 1 };
      d.instances[instId] = { id: instId, partId, transform: translation(at), locked: false };
    });
  },
  selectAfter: (_ctx, _p, patches) => patches.filter((p) => p.path[0] === 'instances' && p.op === 'add').map((p) => String(p.path[1])),
});
