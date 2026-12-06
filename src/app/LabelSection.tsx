import { useEffect, useState } from 'react';
import { LengthField } from './LengthField';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import type { LabelFace, LabelParams } from '../core/commands/ops/label';
import { labelText } from '../core/commands/ops/label';
import { Button } from '../ui/components/button';
import { Input } from '../ui/components/input';
import { NumberField } from '../ui/components/number-field';
import { Actions, Field, Section } from '../ui/components/panel';
import { ToolPanel } from '../ui/components/tool-panel';
import { applyTool, cancelTool, useToolPreview } from './tool-preview';
import { clearLabelSpot, useLabelSpot } from './label-spot';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';

const FACES: [LabelFace, string][] = [['+z', 'Top'], ['-z', 'Bottom'], ['-y', 'Front'], ['+y', 'Back'], ['-x', 'Left'], ['+x', 'Right']];
const labelPreviewOn = () => scene.getState().preview?.commandId === 'instances.label';

/**
 * Engraved labels on the selected copies, as a ToolPanel: the preview is live from the moment the tool opens and
 * follows every change; Apply or Enter commits, Cancel or Esc goes back. Engraved into the mesh when exported.
 */
export function LabelSection() {
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const ids = selection.filter((i) => instances[i]);
  const parts = useScene((s) => s.build.parts);
  const nameOf = (k: number) => parts[instances[ids[k]]?.partId ?? '']?.name;
  const [p, setP] = useState<Omit<LabelParams, 'ids'>>({ text: '{nn}', face: '+z', faceSpace: 'build', height: 5, depth: 0.5, start: 1 });
  const preview = useToolPreview('label');
  const spot = useLabelSpot(); // a click on a selected copy places the label there (label-spot.ts)
  const key = ids.join(',');
  // live: the preview starts with the tool (and with each new selection); leaving drops it
  useEffect(() => {
    if (ids.length) void startPreview('instances.label', { ids, ...p, at: spot });
    return () => { if (labelPreviewOn()) cancelPreview(); };
  }, [key, spot]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ids.length) return null;
  const labelled = ids.filter((i) => instances[i].label).length;
  const update = (next: Partial<Omit<LabelParams, 'ids'>>) => {
    const all = { ...p, ...next };
    setP(all);
    void startPreview('instances.label', { ids, ...all, at: spot });
  };
  return (
    <ToolPanel status={preview?.message} busy={!!preview?.loading} applyDisabled={!preview} onApply={() => void applyTool()} onCancel={cancelTool}>
      <Section title="Label" titleHidden hint={<>Engraves text into each selected copy, for serial numbers or job ids. {'{n}'} counts up ({'{nn}'} → 01, 02 …), {'{part}'} is the part's name, {'{date}'} today as YYMMDD. Letters, digits and - _ / + = only.</>}>
        <Field label="Text" htmlFor="label-text" note={ids.length > 1 ? `${labelText(p.text, p.start ?? 1, nameOf(0))} … ${labelText(p.text, (p.start ?? 1) + ids.length - 1, nameOf(ids.length - 1))}` : labelText(p.text, p.start ?? 1, nameOf(0))}>
          <Input id="label-text" value={p.text} onChange={(e) => update({ text: e.target.value })} />
        </Field>
        <Field label="Side" labelId="label-side" stacked note={spot ? 'At the spot you clicked. Pick a side to go back.' : 'Or click on the part to place it there.'}>
          <ToggleGroup type="single" variant="outline" size="sm" spacing={1} aria-labelledby="label-side" value={spot ? '' : p.face} className="flex-wrap"
            onValueChange={(v) => { if (!v) return; if (spot) { setP({ ...p, face: v as LabelFace }); clearLabelSpot(); } else update({ face: v as LabelFace }); }}>
            {FACES.map(([f, l]) => <ToggleGroupItem key={f} value={f}>{l}</ToggleGroupItem>)}
          </ToggleGroup>
        </Field>
        <Field label="Text height"><LengthField label="Label text height" value={p.height} digits={1} step={0.5} min={1} max={100} onCommit={(v) => update({ height: v })} /></Field>
        <Field label="Depth"><LengthField label="Engraving depth" value={p.depth} digits={2} step={0.1} min={0.1} max={5} onCommit={(v) => update({ depth: v })} /></Field>
        <Field label="First number"><NumberField label="First label number" value={p.start ?? 1} digits={0} min={0} max={99999} onCommit={(v) => update({ start: v })} /></Field>
        {labelled > 0 && <Actions><Button size="sm" variant="ghost" onClick={() => update({ text: '' })}>Remove labels</Button></Actions>}
      </Section>
    </ToolPanel>
  );
}
