import { OffscreenShow } from './OffscreenShow';
import { useEffect, useState } from 'react';
import { LengthField } from './LengthField';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import type { LabelFace, LabelParams } from '../core/commands/ops/label';
import { labelText } from '../core/commands/ops/label';
import { engravedText } from '../geometry/label-font';
import { Button } from '../ui/components/button';
import { Input } from '../ui/components/input';
import { NumberField } from '../ui/components/number-field';
import { Actions, CheckField, Field, Section } from '../ui/components/panel';
import { ToolPanel } from '../ui/components/tool-panel';
import { applyTool, cancelTool, useToolPreview } from './tool-preview';
import { clearLabelSpot, labelSpotStore, setLabelGhost, setLabelSpots, suggestSpots, useLabelSpotHow, useLabelSpots, useLabelSuggesting } from './label-spot';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/components/select';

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
  // reopening on a labelled copy starts from its label, so the live preview shows it unchanged instead of overwriting it
  const labelledId = ids.find((i) => instances[i].label);
  const [p, setP] = useState<Omit<LabelParams, 'ids' | 'at' | 'spots'>>(() => {
    const l = labelledId ? instances[labelledId].label : undefined;
    return { text: l ? l.template ?? l.text : '{nn}', face: l?.side ?? '+z', faceSpace: 'build', height: l?.placement.height ?? 5, depth: l?.placement.depth ?? 0.5, start: l?.start ?? 1, rotation: l?.placement.rotation ?? 0, flat: l?.placement.flat ?? false };
  });
  const preview = useToolPreview('label');
  const spots = useLabelSpots(); // a click on a selected copy places the label there; a new label starts at a suggested spot
  const how = useLabelSpotHow();
  const placing = useLabelSuggesting(); // waiting for a suggestion: no preview on a side meanwhile
  const key = ids.join(',');
  const firstText = ids.length ? engravedText(labelText(p.text, p.start ?? 1, nameOf(0))) : '';
  // where a new selection starts: its label as it was (side or spot), else a suggested spot facing the camera
  useEffect(() => {
    if (!ids.length) return;
    const l = labelledId ? instances[labelledId].label : undefined;
    if (l) { if (!l.side) setLabelSpots([{ partId: instances[labelledId!].partId, point: l.placement.point, normal: l.placement.normal }], 'clicked'); return; }
    void suggestSpots(ids, firstText, p.height);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // live: the preview follows the settings and the spots; leaving drops it
  useEffect(() => {
    if (ids.length && !labelSpotStore.getState().suggesting) void startPreview('instances.label', { ids, ...p, spots });
  }, [key, spots, placing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (labelPreviewOn()) cancelPreview(); }, []);
  // the label that follows the pointer over a selected copy shows the first copy's text at these settings
  useEffect(() => { setLabelGhost({ text: firstText, height: p.height, depth: p.depth, rotation: p.rotation, flat: p.flat }); }, [firstText, p.height, p.depth, p.rotation, p.flat]);
  useEffect(() => () => setLabelGhost(undefined), []);
  if (!ids.length) return null;
  const labelled = ids.filter((i) => instances[i].label).length;
  const update = (next: Partial<Omit<LabelParams, 'ids'>>) => {
    const all = { ...p, ...next };
    setP(all);
    if (!placing) void startPreview('instances.label', { ids, ...all, spots });
  };
  const turn = (deg: number) => update({ rotation: ((((p.rotation ?? 0) + deg) % 360) + 540) % 360 - 180 });
  const where = spots.length ? (how === 'clicked' ? 'clicked' : 'auto') : p.face;
  const pickWhere = (v: string) => {
    if (v === 'clicked') return;
    if (v === 'auto') { void suggestSpots(ids, firstText, p.height); return; }
    setP({ ...p, face: v as LabelFace });
    if (spots.length) clearLabelSpot(); else update({ face: v as LabelFace });
  };
  return (
    <ToolPanel notice={<OffscreenShow />} status={placing ? 'Finding a good spot…' : preview?.message} busy={placing || !!preview?.loading} applyDisabled={!preview || placing} onApply={() => void applyTool()} onCancel={cancelTool}>
      <Section title="Label" titleHidden hint={<>Engraves text into each selected copy, for serial numbers or job ids. The text follows the surface under it. {'{n}'} counts up ({'{nn}'} → 01, 02 …), {'{part}'} is the part's name, {'{date}'} today as YYMMDD. Letters, digits and - _ / + = only.</>}>
        <Field label="Text" htmlFor="label-text" note={ids.length > 1 ? `${firstText} … ${engravedText(labelText(p.text, (p.start ?? 1) + ids.length - 1, nameOf(ids.length - 1)))}` : firstText}>
          <Input id="label-text" value={p.text} onChange={(e) => update({ text: e.target.value })} />
        </Field>
        <Field label="Where" labelId="label-where" stacked note="Or click on the part to place it there.">
          <Select value={where} onValueChange={pickWhere}>
            <SelectTrigger className="w-full" aria-labelledby="label-where"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Suggested spot</SelectItem>
              {how === 'clicked' && <SelectItem value="clicked">Where you clicked</SelectItem>}
              {FACES.map(([f, l]) => <SelectItem key={f} value={f}>{l} side</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Rotation">
          <div className="flex gap-1">
            <NumberField label="Label rotation" unit="°" value={p.rotation ?? 0} digits={0} step={15} min={-180} max={180} onCommit={(v) => update({ rotation: v })} />
            <Button size="sm" variant="ghost" aria-label="Turn the label 90°" onClick={() => turn(90)}>90°</Button>
          </div>
        </Field>
        <Field label="Text height"><LengthField label="Label text height" value={p.height} digits={1} step={0.5} min={1} max={100} onCommit={(v) => update({ height: v })} /></Field>
        <Field label="Depth"><LengthField label="Engraving depth" value={p.depth} digits={2} step={0.1} min={0.1} max={5} onCommit={(v) => update({ depth: v })} /></Field>
        <Field label="First number"><NumberField label="First label number" value={p.start ?? 1} digits={0} min={0} max={99999} onCommit={(v) => update({ start: v })} /></Field>
        <CheckField id="label-follow" label="Follow the surface" checked={!p.flat} onCheckedChange={(c) => update({ flat: !c })} hint="On: the text wraps onto curved surfaces, so every letter is engraved to the same depth. Off: the text lies flat, touching the surface at its centre." />
        {labelled > 0 && <Actions><Button size="sm" variant="ghost" onClick={() => update({ text: '' })}>Remove labels</Button></Actions>}
      </Section>
    </ToolPanel>
  );
}
