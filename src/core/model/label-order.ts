/**
 * The order labels number copies in. `position` (the default) reads the plate like a page: rows from the front
 * (−Y) back, left to right in each row; a copy joins a row when its centre is within half a copy's depth of the
 * row's first copy. `selection` keeps the order the copies were selected in.
 */
import type { Build, Id, MeshInfo } from './types';
import { instanceBounds } from './bounds';

export type LabelOrder = 'position' | 'selection';

export function labelOrder(build: Build, ids: Id[], order: LabelOrder | undefined, info: (meshId: Id) => MeshInfo | undefined): Id[] {
  if (order === 'selection') return ids;
  const items = ids.flatMap((id) => {
    const inst = build.instances[id];
    const part = inst && build.parts[inst.partId];
    const b = part && instanceBounds(info(part.meshId), inst.transform);
    const x = b ? (b.min[0] + b.max[0]) / 2 : inst?.transform[12] ?? 0;
    const y = b ? (b.min[1] + b.max[1]) / 2 : inst?.transform[13] ?? 0;
    const depth = b ? b.max[1] - b.min[1] : 0;
    return inst ? [{ id, x, y, depth }] : [];
  });
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: (typeof items)[] = [];
  for (const it of items) {
    const row = rows.at(-1);
    if (row && it.y - row[0].y <= Math.max(1, row[0].depth / 2)) row.push(it); else rows.push([it]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x || a.y - b.y)).map((it) => it.id);
}
