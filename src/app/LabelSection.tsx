import { useEffect, useState } from 'react';
import { LengthField } from './LengthField';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import type { LabelFace, LabelParams } from '../core/commands/ops/label';
import { labelText } from '../core/commands/ops/label';
import { Button } from '../ui/components/button';
import { Input } from '../ui/components/input';
import { NumberField } from '../ui/components/number-field';
import { Hint } from '../ui/components/hint';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';

const FACES: [LabelFace, string][] = [['+z', 'Top'], ['-z', 'Bottom'], ['-y', 'Front'], ['+y', 'Back'], ['-x', 'Left'], ['+x', 'Right']];
const labelPreviewOn = () => scene.getState().preview?.commandId === 'instances.label';

/** Engraved labels on the selected copies. Live preview; engraved into the mesh when exported. */
export function LabelSection() {
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const ids = selection.filter((i) => instances[i]);
  const [p, setP] = useState<Omit<LabelParams, 'ids'>>({ text: '{nn}', face: '+z', height: 5, depth: 0.5, start: 1 });
  const key = ids.join(',');
  useEffect(() => () => { if (labelPreviewOn()) cancelPreview(); }, [key]);
  if (!ids.length) return null;
  const labelled = ids.filter((i) => instances[i].label).length;
  const update = (next: Partial<Omit<LabelParams, 'ids'>>, force = false) => {
    const all = { ...p, ...next };
    setP(all);
    if (force || labelPreviewOn()) void startPreview('instances.label', { ids, ...all });
  };
  return (
    <section>
      <h2>Label</h2>
      <Hint corner>Engraves text into each selected copy, for serial numbers or job ids. {'{n}'} counts up ({'{nn}'} → 01, 02 …). Letters, digits and - _ / + = only.</Hint>
      <div className="field-row"><label htmlFor="label-text">Text</label>
        <Input id="label-text" className="h-7" value={p.text} onChange={(e) => update({ text: e.target.value })} /></div>
      <p className="muted mt-1">{ids.length > 1 ? `${labelText(p.text, p.start ?? 1)} … ${labelText(p.text, (p.start ?? 1) + ids.length - 1)}` : labelText(p.text, p.start ?? 1)}</p>
      <ToggleGroup type="single" variant="outline" size="sm" spacing={1} aria-label="Side of the part" value={p.face} className="mt-2 flex-wrap" onValueChange={(v) => { if (v) update({ face: v as LabelFace }); }}>
        {FACES.map(([f, l]) => <ToggleGroupItem key={f} value={f}>{l}</ToggleGroupItem>)}
      </ToggleGroup>
      <div className="field-row mt-2"><label>Text height</label><LengthField size="sm" label="Label text height" value={p.height} digits={1} step={0.5} min={1} max={100} onCommit={(v) => update({ height: v })} /></div>
      <div className="field-row mt-2"><label>Depth</label><LengthField size="sm" label="Engraving depth" value={p.depth} digits={2} step={0.1} min={0.1} max={5} onCommit={(v) => update({ depth: v })} /></div>
      <div className="field-row mt-2"><label>First number</label><NumberField size="sm" label="First label number" value={p.start ?? 1} digits={0} min={0} max={99999} onCommit={(v) => update({ start: v })} /></div>
      <div className="toolrow mt-2">
        <Button size="sm" variant="outline" onClick={() => update({}, true)}>Preview labels</Button>
        {labelled > 0 && <Button size="sm" variant="ghost" onClick={() => void startPreview('instances.label', { ids, ...p, text: '' })}>Remove labels</Button>}
      </div>
    </section>
  );
}
