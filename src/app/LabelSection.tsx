import { OffscreenShow } from './OffscreenShow';
import { useEffect, useState } from 'react';
import { LengthField } from './LengthField';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import type { LabelFace, LabelParams } from '../core/commands/ops/label';
import { labelText } from '../core/commands/ops/label';
import { engravedText, readability, strokeWidth, textWidth } from '../geometry/label-font';
import { fmtLength } from '../core/units';
import { run } from '../core/model/store';
import { closeTool } from './drawer';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { meshes } from '../geometry/client';
import { labelOrder } from '../core/model/label-order';
import { setLabelTags } from './LabelTags';
import { Button } from '../ui/components/button';
import { Input } from '../ui/components/input';
import { NumberField } from '../ui/components/number-field';
import { CheckField, Field, Note, Section } from '../ui/components/panel';
import { ToolPanel } from '../ui/components/tool-panel';
import { applyTool, cancelTool, useToolPreview } from './tool-preview';
import { clearLabelSpot, labelSpotStore, setLabelGhost, setLabelSpots, suggestSpots, useLabelSpotHow, useLabelSpots, useLabelSuggesting } from './label-spot';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/components/select';

const FACES: [LabelFace, string][] = [['+z', 'Top'], ['-z', 'Bottom'], ['-y', 'Front'], ['+y', 'Back'], ['-x', 'Left'], ['+x', 'Right']];
const labelPreviewOn = () => scene.getState().preview?.commandId === 'instances.label';

/**
 * Engraved labels on the selected copies, as a ToolPanel: the preview is live from the moment the tool opens and
 * follows every change; Apply or Enter commits, Cancel or Esc goes back. Engraved into (or raised on) the mesh in the exported file.
 */
export function LabelSection() {
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const ids = selection.filter((i) => instances[i]);
  const parts = useScene((s) => s.build.parts);
  // reopening on a labelled copy starts from its label, so the live preview shows it unchanged instead of overwriting it
  const labelledId = ids.find((i) => instances[i].label);
  const [p, setP] = useState<Omit<LabelParams, 'ids' | 'at' | 'spots'>>(() => {
    const l = labelledId ? instances[labelledId].label : undefined;
    return { text: l ? l.template ?? l.text : '{nn}', face: l?.side ?? '+z', faceSpace: 'build', height: l?.placement.height ?? 5, depth: l?.placement.depth ?? 0.5, start: l?.start ?? 1, rotation: l?.placement.rotation ?? 0, flat: l?.placement.flat ?? false, raised: l?.placement.raised ?? false, order: l?.order ?? 'position' };
  });
  const preview = useToolPreview('label');
  const spots = useLabelSpots(); // a click on a selected copy places the label there; a new label starts at a suggested spot
  const how = useLabelSpotHow();
  const placing = useLabelSuggesting(); // waiting for a suggestion: no preview on a side meanwhile
  const key = ids.join(',');
  const build = useScene((s) => s.build);
  // the text each copy gets, in numbering order (left to right by default), as the command will number them
  const ordered = labelOrder(build, ids, p.order, (m) => meshes.info(m));
  const texts = ordered.map((id, k) => engravedText(labelText(p.text, (p.start ?? 1) + k, parts[instances[id].partId]?.name)));
  const firstText = texts[0] ?? '';
  const numbered = /\{n+\}/.test(p.text);
  useEffect(() => { setLabelTags(numbered || new Set(texts).size > 1 ? Object.fromEntries(ordered.map((id, k) => [id, texts[k]])) : {}); }, [texts.join('\n'), ordered.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setLabelTags({}), []);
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
  const insert = (token: string) => update({ text: p.text + (p.text && !/[-_/+=]$/.test(p.text) ? '-' : '') + token });
  const turn = (deg: number) => update({ rotation: ((((p.rotation ?? 0) + deg) % 360) + 540) % 360 - 180 });
  const remove = async () => {
    if (labelPreviewOn()) cancelPreview();
    await run('instances.label', { ids, text: '', face: p.face, height: p.height, depth: p.depth });
    closeTool();
  };
  const size = `${fmtLength(textWidth(firstText, p.height), 0)} × ${fmtLength(p.height, 1)}, ${fmtLength(strokeWidth(p.height), 2)} lines`;
  const readable = readability(p.height, p.depth, p.raised);
  const where = spots.length ? (how === 'clicked' ? 'clicked' : 'auto') : p.face;
  const pickWhere = (v: string) => {
    if (v === 'clicked') return;
    if (v === 'auto') { void suggestSpots(ids, firstText, p.height); return; }
    setP({ ...p, face: v as LabelFace });
    if (spots.length) clearLabelSpot(); else update({ face: v as LabelFace });
  };
  return (
    <ToolPanel notice={<OffscreenShow />} extra={labelled > 0 ? <Button size="sm" variant="ghost" onClick={() => void remove()}>Remove label</Button> : undefined} status={placing ? 'Finding a good spot…' : preview?.message} busy={placing || !!preview?.loading} applyDisabled={!preview || placing} onApply={() => void applyTool()} onCancel={cancelTool}>
      <Section title="Label" titleHidden hint={<>Engraves or raises text on each selected copy, for serial numbers or job ids. The text follows the surface under it. {'{n}'} counts up ({'{nn}'} → 01, 02 …), left to right across the plate, front row first, {'{part}'} is the part's name, {'{date}'} today as YYMMDD. Any letter, digit or sign on the keyboard; accented letters are left out.</>}>
        <Field label="Text" htmlFor="label-text" stacked note={texts.length > 1 ? (texts.length > 3 ? `${texts[0]}, ${texts[1]} … ${texts.at(-1)}` : texts.join(', ')) : firstText}>
          <div className="flex w-full flex-col items-start gap-1">
            <Input id="label-text" value={p.text} onChange={(e) => update({ text: e.target.value })} />
            <div className="flex gap-1">
              <Button size="xs" variant="ghost" aria-label="Add a number" onClick={() => insert('{nn}')}>+ Number</Button>
              <Button size="xs" variant="ghost" aria-label="Add the part's name to the text" onClick={() => insert('{part}')}>+ Name</Button>
              <Button size="xs" variant="ghost" aria-label="Add today's date" onClick={() => insert('{date}')}>+ Date</Button>
            </div>
          </div>
        </Field>
        {numbered && (
          <Field label="Numbering" labelId="label-order" stacked>
            <div className="flex w-full gap-1">
              {ids.length > 1 && (
                <div className="min-w-0 flex-1"><Select value={p.order ?? 'position'} onValueChange={(v) => update({ order: v as 'position' | 'selection' })}>
                  <SelectTrigger className="w-full" aria-labelledby="label-order"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="position">Left to right</SelectItem>
                    <SelectItem value="selection">As selected</SelectItem>
                  </SelectContent>
                </Select></div>
              )}
              <NumberField label="First label number" prefix="from" className="w-24" value={p.start ?? 1} digits={0} min={0} max={99999} onCommit={(v) => update({ start: v })} />
            </div>
          </Field>
        )}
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
        <CheckField id="label-follow" label="Follow the surface" checked={!p.flat} onCheckedChange={(c) => update({ flat: !c })} hint="On: the text wraps onto curved surfaces, so every letter is cut to the same depth. Off: the text lies flat, touching the surface at its centre." />
      </Section>
      <Section title="Look">
        <Field label="Style" labelId="label-style" wide>
          <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="label-style" value={p.raised ? 'raised' : 'engraved'} onValueChange={(v) => v && update({ raised: v === 'raised' })}>
            <ToggleGroupItem value="engraved">Engrave</ToggleGroupItem>
            <ToggleGroupItem value="raised">Emboss</ToggleGroupItem>
          </ToggleGroup>
        </Field>
        <Field label="Text height"><LengthField label="Label text height" value={p.height} digits={1} step={0.5} min={1} max={100} onCommit={(v) => update({ height: v })} /></Field>
        <Field label={p.raised ? 'Raised by' : 'Depth'}>
          <LengthField label={p.raised ? 'Label raised by' : 'Engraving depth'} value={p.depth} digits={2} step={0.1} min={0.1} max={5} onCommit={(v) => update({ depth: v })} />
        </Field>
        <Note>{readable ?? size}</Note>
      </Section>
    </ToolPanel>
  );
}
