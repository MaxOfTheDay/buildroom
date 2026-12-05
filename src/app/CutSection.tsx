import { useEffect, useState } from 'react';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import { meshes } from '../geometry/client';
import type { CutAxis } from '../core/commands/ops/cut';
import { Button } from '../ui/components/button';
import { NumberField } from '../ui/components/number-field';
import { Hint } from '../ui/components/hint';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';

const K: Record<CutAxis, number> = { x: 0, y: 1, z: 2 };
const cutPreviewOn = () => scene.getState().preview?.commandId === 'parts.cut';

/** Cut the selected part with a plane across X, Y or Z (part coordinates). Preview, then Apply in the preview bar. */
export function CutSection() {
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const parts = useScene((s) => s.build.parts);
  const partIds = [...new Set(selection.map((i) => instances[i]?.partId).filter(Boolean))] as string[];
  const part = partIds.length === 1 ? parts[partIds[0]] : undefined;
  const b = part && meshes.info(part.meshId)?.bounds;
  const [axis, setAxis] = useState<CutAxis>('z');
  const [offset, setOffset] = useState(0);
  const mid = (a: CutAxis) => (b ? +((b.min[K[a]] + b.max[K[a]]) / 2).toFixed(2) : 0);
  useEffect(() => { setOffset(mid(axis)); return () => { if (cutPreviewOn()) cancelPreview(); }; }, [part?.meshId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!partIds.length) return null;
  if (!part || !b) return <section><h2>Cut part</h2><p className="muted">Select copies of one part to cut it.</p></section>;

  const show = (a: CutAxis, o: number, force = false) => {
    setAxis(a); setOffset(o);
    if (force || cutPreviewOn()) void startPreview('parts.cut', { partId: part.id, axis: a, offset: o });
  };
  const lo = b.min[K[axis]], hi = b.max[K[axis]];
  return (
    <section>
      <h2>Cut part</h2>
      <Hint corner>Splits {part.name} into two parts along a plane, for parts that do not fit or need separate orientations. Every copy is cut.</Hint>
      <ToggleGroup type="single" variant="outline" size="sm" aria-label="Cut across" value={axis} onValueChange={(v) => { if (v) show(v as CutAxis, mid(v as CutAxis)); }}>
        {(['x', 'y', 'z'] as const).map((a) => <ToggleGroupItem key={a} value={a}>{a.toUpperCase()}</ToggleGroupItem>)}
      </ToggleGroup>
      <div className="field-row mt-2">
        <label>Plane at {axis.toUpperCase()} <span className="muted">({+lo.toFixed(1)} to {+hi.toFixed(1)})</span></label>
        <NumberField size="sm" label={`Cut plane position along ${axis.toUpperCase()} in mm`} unit="mm" value={offset} digits={2} step={1} min={lo} max={hi} onCommit={(v) => show(axis, v)} />
      </div>
      <div className="toolrow mt-2"><Button size="sm" variant="outline" onClick={() => show(axis, offset, true)}>Preview cut</Button></div>
    </section>
  );
}
