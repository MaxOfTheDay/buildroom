import { useEffect, useState } from 'react';
import { LengthField } from './LengthField';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import { meshes } from '../geometry/client';
import type { CutAxis } from '../core/commands/ops/cut';
import { Button } from '../ui/components/button';
import { Actions, Field, Note, Section } from '../ui/components/panel';
import { fmtLength } from '../core/units';
import { useSettings } from '../core/settings';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';

const K: Record<CutAxis, number> = { x: 0, y: 1, z: 2 };
const cutPreviewOn = () => scene.getState().preview?.commandId === 'parts.cut';

/** Cut the selected part with a plane across X, Y or Z (part coordinates). Preview, then Apply in the preview bar. */
export function CutSection() {
  useSettings((s) => s.displayUnits);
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
  if (!part || !b) return <Section title="Cut part" titleHidden><Note>Select copies of one part to cut it.</Note></Section>;

  const show = (a: CutAxis, o: number, force = false) => {
    setAxis(a); setOffset(o);
    if (force || cutPreviewOn()) void startPreview('parts.cut', { partId: part.id, axis: a, offset: o });
  };
  const lo = b.min[K[axis]], hi = b.max[K[axis]];
  return (
    <Section title="Cut part" titleHidden hint={`Splits ${part.name} into two parts along a plane, for parts that do not fit or need separate orientations. Every copy is cut.`}>
      <Field label="Across" labelId="cut-axis" wide>
        <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="cut-axis" value={axis} onValueChange={(v) => { if (v) show(v as CutAxis, mid(v as CutAxis)); }}>
          {(['x', 'y', 'z'] as const).map((a) => <ToggleGroupItem key={a} value={a}>{a.toUpperCase()}</ToggleGroupItem>)}
        </ToggleGroup>
      </Field>
      <Field label={`Plane at ${axis.toUpperCase()}`} note={`${fmtLength(lo)} to ${fmtLength(hi)}`}>
        <LengthField size="sm" label={`Cut plane position along ${axis.toUpperCase()}`} value={offset} digits={2} step={1} min={lo} max={hi} onCommit={(v) => show(axis, v)} />
      </Field>
      <Actions><Button size="sm" variant="outline" onClick={() => show(axis, offset, true)}>Preview cut</Button></Actions>
    </Section>
  );
}
