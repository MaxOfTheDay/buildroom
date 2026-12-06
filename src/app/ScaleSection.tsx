import { OffscreenShow } from './OffscreenShow';
import { useEffect, useState } from 'react';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import { Button } from '../ui/components/button';
import { NumberField } from '../ui/components/number-field';
import { Actions, AxisFields, CheckField, Note, Section } from '../ui/components/panel';
import { LengthField, useLengthUnit } from './LengthField';
import { useVolume } from './MachinePicker';
import { meshes } from '../geometry/client';
import { fmtLengths } from '../core/units';
import { ToolPanel } from '../ui/components/tool-panel';
import { applyTool, cancelTool, useToolPreview, usePreviewDropped, shouldRedraw } from './tool-preview';
import { axisPermutation } from '../core/model/axes';
import { SCALE_PCT } from '../core/commands/ops/scale';
import { setScaleMark } from './tool-marks';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { Field } from '../ui/components/panel';
import { compose, decompose, translate } from '../core/model/mat4';
import { instanceBounds } from '../core/model/bounds';
import type { Instance } from '../core/model/types';

type F = [number, number, number];

/**
 * Scale the geometry of the selected parts (all their copies) by plain percentages, e.g. shrinkage compensation per
 * axis. Units are a fact about the file (File units on the part card), not a scale. A ToolPanel: every change shows a
 * live preview, Apply or Enter commits, Cancel or Esc goes back. With one copy of a part with several selected, a scope
 * choice also offers "This copy only" (instances.scale: the copy's own scale, its bottom centre kept); it is the one
 * place a copy is scaled on its own.
 */
export function ScaleSection() {
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const parts = useScene((s) => s.build.parts);
  const preview = useToolPreview('scale');
  const partIds = [...new Set(selection.map((i) => instances[i]?.partId).filter(Boolean))] as string[];
  const [pct, setPct] = useState<F>([100, 100, 100]);
  const [uniform, setUniform] = useState(true);
  const unit = useLengthUnit();
  // scope: the part (every copy) or, with one copy of several selected, that copy alone
  const one = selection.length === 1 ? instances[selection[0]] : undefined;
  const siblings = one ? Object.values(instances).filter((i) => i.partId === one.partId).length : 0;
  const ownScale = one ? decompose(one.transform).scale : undefined;
  const copyScaled = !!ownScale && ownScale.some((v) => Math.abs(v - 1) > 1e-4);
  const scopable = !!one && (siblings > 1 || copyScaled);
  const [scope, setScope] = useState<'part' | 'copy'>(copyScaled ? 'copy' : 'part');
  const copyOnly = scopable && scope === 'copy';
  const { vol } = useVolume();
  const key = partIds.map((p) => `${p}:${parts[p]?.meshId}`).join(','); // applying a scale makes a new mesh: start again from 100 %
  // a new selection starts from 100 %; leaving it drops a running scale preview
  const copyKey = copyOnly ? `${one!.id}:${Array.from(one!.transform).join(',')}` : ''; // a scaled copy starts again from 100 %
  useEffect(() => { setPct([100, 100, 100]); return () => { if (scenePreviewIsScale()) cancelPreview(); }; }, [key, copyKey]);
  // while the preview is on, the view keeps the copies' size before the change (tool-marks.ts)
  const markKey = preview ? `${key}|${pct.join(',')}` : '';
  useEffect(() => {
    if (!markKey) { setScaleMark(undefined); return; }
    const b1 = partIds.length === 1 ? meshes.info(parts[partIds[0]]!.meshId)?.bounds : undefined;
    const now = b1?.max.map((v, k) => v - b1.min[k]);
    const sel = selection.map((i) => instances[i]).find(Boolean);
    const pm = partIds.length === 1 && sel ? axisPermutation(sel.transform) : [0, 1, 2];
    const own = copyOnly && ownScale ? ownScale : [1, 1, 1];
    setScaleMark({ partIds, instanceIds: copyOnly ? [one!.id] : undefined, now: now && pm.map((j) => now[j] * own[j]), after: now && pm.map((j) => (now[j] * own[j] * pct[j]) / 100) });
  }, [markKey, copyOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setScaleMark(undefined), []);
  const previewScale = (next: F) => {
    if (next.every((v) => v === 100)) { if (scenePreviewIsScale()) cancelPreview(); return; }
    if (copyOnly) void startPreview('instances.scale', { transforms: { [one!.id]: Array.from(scaledCopy(one!, next.map((v) => v / 100) as F)) } });
    else void startPreview('parts.scale', { partIds, factors: next.map((v) => v / 100) as F });
  };
  const show = (next: F) => { setPct(next); previewScale(next); };
  // a change to the build drops the preview (preview.ts): draw it again from the fields, or Apply has nothing to apply
  const dropped = usePreviewDropped('scale');
  useEffect(() => { if (dropped && partIds.length && shouldRedraw('scale')) previewScale(pct); }, [dropped]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!partIds.length) return null;

  const pickScope = (v: string) => {
    if (v !== 'part' && v !== 'copy') return;
    if (scenePreviewIsScale()) cancelPreview();
    setPct([100, 100, 100]); setScope(v);
  };
  // fields are in build axes as the first selected copy sits; percentages are kept per part axis
  const first = selection.map((i) => instances[i]).find(Boolean);
  const perm = partIds.length === 1 && first ? axisPermutation(first.transform) : [0, 1, 2];
  const setAxis = (k: number, v: number) => show(uniform ? [v, v, v] : (pct.map((x, j) => (j === perm[k] ? v : x)) as F));

  const copies = Object.values(instances).filter((i) => partIds.includes(i.partId)).length;
  // one part: show its size too, and let a target size set the percentage (the usual ask: "make it 120 mm long")
  const b = partIds.length === 1 ? meshes.info(parts[partIds[0]]!.meshId)?.bounds : undefined;
  const size = b ? b.max.map((v, k) => (v - b.min[k]) * (copyOnly && ownScale ? ownScale[k] : 1)) : undefined;
  const after = size?.map((v, k) => (v * pct[k]) / 100);
  const setSize = (k: number, v: number) => {
    const j0 = perm[k];
    if (!size || size[j0] <= 0) return;
    // a size beyond the percentage limits is held at the limit (the field then shows the size that is used)
    const p = Math.min(SCALE_PCT.max, Math.max(SCALE_PCT.min, +((v / size[j0]) * 100).toFixed(4)));
    show(uniform ? [p, p, p] : (pct.map((x, j) => (j === j0 ? p : x)) as F));
  };
  // fits in some axis-aligned orientation: compare sorted sizes (a copy can be turned to fit)
  const fits = !after || !vol.known || fitsSorted(after, [vol.size.x, vol.size.y, vol.size.z]);
  const status = preview ? preview.message : 'Enter a percentage to see the result.';

  return (
    <ToolPanel notice={<OffscreenShow />} status={status} busy={!!preview?.loading} applyDisabled={!preview} onApply={() => void applyTool()} onCancel={cancelTool}>
      <Section title="Scale part" titleHidden hint={copyOnly ? 'Changes this copy only; the other copies keep the size of the part. Rare in powder bed work: usually every copy should match.' : `Changes the part itself, so all ${copies} ${copies === 1 ? 'copy' : 'copies'} follow. Use it for shrinkage compensation; a file without units is fixed with File units on the part card.`}>
        {scopable && <Field label="Change" labelId="scale-scope" stacked>
          <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="scale-scope" value={copyOnly ? 'copy' : 'part'} onValueChange={pickScope}>
            <ToggleGroupItem value="part">{siblings === 1 ? 'The part' : `All ${siblings} copies`}</ToggleGroupItem>
            <ToggleGroupItem value="copy">This copy only</ToggleGroupItem>
          </ToggleGroup>
        </Field>}
        {copyOnly && copyScaled && <Note>This copy is scaled differently from the other copies.{' '}
          <Button variant="link" size="inline" onClick={() => void startPreview('instances.scale', { transforms: { [one!.id]: Array.from(scaledCopy(one!, ownScale!.map((v) => 1 / v) as F)) } })}>Match the part</Button></Note>}
        {!fits && after && <Note>At {fmtLengths(after)} the part no longer fits the build volume in any orientation.</Note>}
        {after && <AxisFields label="Size" unit={unit}>
          {[0, 1, 2].map((k) => <LengthField key={k} showUnit={false} prefix={'XYZ'[k]} label={`Size ${'XYZ'[k]}`} value={after[perm[k]]} digits={2} step={1} min={0.01} max={100000} onCommit={(v) => setSize(k, v)} />)}
        </AxisFields>}
        <AxisFields label="Scale" unit="%">
          {[0, 1, 2].map((k) => <NumberField key={k} prefix={'XYZ'[k]} label={`Scale ${'XYZ'[k]} in percent`} value={pct[perm[k]]} digits={2} step={0.1} min={SCALE_PCT.min} max={SCALE_PCT.max} onCommit={(v) => setAxis(k, v)} />)}
        </AxisFields>
        <CheckField id="scale-uniform" label="Keep proportions" checked={uniform} onCheckedChange={setUniform} />
        {preview && <Actions><Button size="sm" variant="ghost" onClick={() => show([100, 100, 100])}>Reset</Button></Actions>}
      </Section>
    </ToolPanel>
  );
}

/** True when sizes `a` fit in box `v` turned to any axis-aligned orientation. */
const fitsSorted = (a: number[], v: number[]) => { const s = [...a].sort((x, y) => x - y), t = [...v].sort((x, y) => x - y); return s.every((x, k) => x <= t[k] + 1e-6); };

const scenePreviewIsScale = () => ['parts.scale', 'instances.scale'].includes(scene.getState().preview?.commandId ?? '');

/** The copy's transform with its own scale times `f` (part axes), its bottom centre where it was. */
function scaledCopy(inst: Instance, f: F) {
  const info = meshes.info(scene.getState().build.parts[inst.partId]?.meshId);
  const t = decompose(inst.transform);
  const m = compose({ ...t, scale: t.scale.map((v, k) => v * f[k]) as F });
  const before = instanceBounds(info, inst.transform), after = instanceBounds(info, m);
  if (!before || !after) return m;
  const c = (bx: NonNullable<typeof before>, k: number) => (bx.min[k] + bx.max[k]) / 2;
  return translate(m, [c(before, 0) - c(after, 0), c(before, 1) - c(after, 1), before.min[2] - after.min[2]]);
}
