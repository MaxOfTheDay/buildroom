import type { Command, Id } from '../../model/types';
import { edit, newId } from '../../model/build';
import { registerCommand } from '../registry';
import { translate } from '../../model/mat4';
import { instanceBounds, type Box } from '../../model/bounds';
import { placeOnPlate } from '../../model/arrange';
import { effectiveVolume } from '../../../machines';
import { whatCopies, partLabel } from '../../model/diff';

export interface QuantityParams { partId: Id; quantity: number }

/**
 * Sets how many copies of a part the build holds. New copies keep the orientation and scale
 * of the part's last copy and go to free spots on the plate; removing takes the newest
 * unlocked copies first. Auto-nest places them properly later.
 */
export const setQuantity: Command<QuantityParams> = registerCommand<QuantityParams>({
  id: 'parts.setQuantity',
  palette: 'panel',
  label: 'Set quantity',
  stages: ['import', 'inspect', 'place'],
  describe: ({ partId, quantity }, before) => `${partLabel(before.parts[partId]?.name ?? 'Part')} × ${Object.values(before.instances).filter((i) => i.partId === partId).length} → ${quantity}`,
  mergeKey: ({ partId }) => partId,
  // the copies of one part are one setting: changes to it merge until another step comes ("Star topper × 2 → 4")
  mergeWindowMs: Infinity,
  isAvailable: (ctx) => Object.keys(ctx.build.parts).length > 0,
  async apply(ctx, { partId, quantity }) {
    const part = ctx.build.parts[partId];
    if (!part) throw new Error('Unknown part');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5000) throw new Error('Quantity must be a whole number from 1 to 5000');
    const own = Object.values(ctx.build.instances).filter((i) => i.partId === partId);
    if (quantity === own.length) return [];
    if (quantity < own.length) {
      const removable = own.filter((i) => !i.locked).reverse().slice(0, own.length - quantity);
      if (own.length - removable.length > quantity) throw new Error('Unlock copies to remove them');
      return edit(ctx.build, (d) => {
        for (const i of removable) delete d.instances[i.id];
        d.parts[partId].quantity = quantity;
      });
    }
    const template = own.at(-1);
    if (!template) throw new Error('The part has no copy to duplicate');
    const info = ctx.geometry.info(part.meshId);
    const b = instanceBounds(info, template.transform);
    const n = quantity - own.length;
    const v = effectiveVolume(ctx.machine, ctx.build.machineOverrides.buildVolume);
    const area: Box = v.known ? v.plate : { min: [-200, -200, 0], max: [200, 200, 0] };
    const existing = Object.values(ctx.build.instances).map((i) => instanceBounds(ctx.geometry.info(ctx.build.parts[i.partId]?.meshId), i.transform)).filter((x): x is Box => !!x);
    const size = { x: b ? b.max[0] - b.min[0] : 10, y: b ? b.max[1] - b.min[1] : 10 };
    const spots = placeOnPlate(Array.from({ length: n }, () => size), area, existing);
    const c = b ? [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]] : [template.transform[12], template.transform[13], 0];
    return edit(ctx.build, (d) => {
      for (const s of spots) {
        const id = newId('inst');
        d.instances[id] = { id, partId, locked: false, transform: translate(template.transform, [s[0] - c[0], s[1] - c[1], -c[2]]) };
      }
      d.parts[partId].quantity = quantity;
    });
  },
});

export interface LockParams { ids: Id[]; locked: boolean }

/** Locked copies keep their place: transforms, arrange and auto-nest leave them alone. */
export const setLocked: Command<LockParams> = registerCommand<LockParams>({
  id: 'instances.setLocked',
  label: 'Lock or unlock',
  shortcut: 'L',
  describe: ({ ids, locked }, before) => `${locked ? 'Lock' : 'Unlock'} ${whatCopies(before, ids)}`,
  stages: ['place'],
  isAvailable: (ctx) => ctx.selection.length > 0,
  defaultParams: (ctx) => ({ ids: ctx.selection, locked: !ctx.selection.every((id) => ctx.build.instances[id]?.locked) }),
  async apply(ctx, { ids, locked }) {
    return edit(ctx.build, (d) => { for (const id of ids) if (d.instances[id]) d.instances[id].locked = locked; });
  },
});
