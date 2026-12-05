import { useScene, run } from '../core/model/store';
import type { StageId } from '../core/model/types';
import { Label } from '../ui/components/label';
import { NumberField } from '../ui/components/number-field';

/**
 * How many copies of the selected part the build holds, on the part card next to its size (one part selected,
 * Inspect and Place). Setting copies is secondary, so it lives here and not on every parts-list row.
 */
export function PartCopies({ stage }: { stage: StageId }) {
  const partId = useScene((s) => {
    const ids = new Set(s.selection.map((id) => s.build.instances[id]?.partId).filter(Boolean));
    return ids.size === 1 ? [...ids][0] : undefined;
  });
  const copies = useScene((s) => (partId ? Object.values(s.build.instances).filter((i) => i.partId === partId).length : 0));
  if (!partId || (stage !== 'inspect' && stage !== 'place')) return null;
  return (
    <div className="part-copies">
      <Label htmlFor="part-copies" className="text-xs font-normal text-muted-foreground">Copies</Label>
      <NumberField id="part-copies" label="Copies" size="sm" className="w-14" value={copies} digits={0} min={1} max={5000}
        onCommit={(v) => void run('parts.setQuantity', { partId, quantity: Math.round(v) })} />
    </div>
  );
}
