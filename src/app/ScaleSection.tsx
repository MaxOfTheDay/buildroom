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
import { applyTool, cancelTool, useToolPreview } from './tool-preview';
import { axisPermutation } from '../core/model/axes';
import { SCALE_PCT } from '../core/commands/ops/scale';
import { setScaleMark } from './tool-marks';

type F = [number, number, number];

/**
 * Scale the geometry of the selected parts (all their copies) by plain percentages, e.g. shrinkage compensation per
 * axis. Units are a fact about the file (File units on the part card), not a scale. A ToolPanel: every change shows a
 * live preview, Apply or Enter commits, Cancel or Esc goes back.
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
  const { vol } = useVolume();
  const key = partIds.map((p) => `${p}:${parts[p]?.meshId}`).join(','); // applying a scale makes a new mesh: start again from 100 %
  // a new selection starts from 100 %; leaving it drops a running scale preview
  useEffect(() => { setPct([100, 100, 100]); return () => { if (scenePreviewIsScale()) cancelPreview(); }; }, [key]);
  // while the preview is on, the view keeps the copies' size before the change (tool-marks.ts)
  const markKey = preview ? `${key}|${pct.join(',')}` : '';
  useEffect(() => {
    if (!markKey) { setScaleMark(undefined); return; }
    const b1 = partIds.length === 1 ? meshes.info(parts[partIds[0]]!.meshId)?.bounds : undefined;
    const now = b1?.max.map((v, k) => v - b1.min[k]);
    const sel = selection.map((i) => instances[i]).find(Boolean);
    const pm = partIds.length === 1 && sel ? axisPermutation(sel.transform) : [0, 1, 2];
    setScaleMark({ partIds, now: now && pm.map((j) => now[j]), after: now && pm.map((j) => (now[j] * pct[j]) / 100) });
  }, [markKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setScaleMark(undefined), []);
  if (!partIds.length) return null;

  const show = (next: F) => {
    setPct(next);
    if (next.every((v) => v === 100)) { if (scenePreviewIsScale()) cancelPreview(); return; }
    void startPreview('parts.scale', { partIds, factors: next.map((v) => v / 100) as F });
  };
  // fields are in build axes as the first selected copy sits; percentages are kept per part axis
  const first = selection.map((i) => instances[i]).find(Boolean);
  const perm = partIds.length === 1 && first ? axisPermutation(first.transform) : [0, 1, 2];
  const setAxis = (k: number, v: number) => show(uniform ? [v, v, v] : (pct.map((x, j) => (j === perm[k] ? v : x)) as F));

  const copies = Object.values(instances).filter((i) => partIds.includes(i.partId)).length;
  // one part: show its size too, and let a target size set the percentage (the usual ask: "make it 120 mm long")
  const b = partIds.length === 1 ? meshes.info(parts[partIds[0]]!.meshId)?.bounds : undefined;
  const size = b ? b.max.map((v, k) => v - b.min[k]) : undefined;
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
      <Section title="Scale part" titleHidden hint={`Changes the part itself, so all ${copies} ${copies === 1 ? 'copy' : 'copies'} follow. Use it for shrinkage compensation; a file without units is fixed with File units on the part card.`}>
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

const scenePreviewIsScale = () => scene.getState().preview?.commandId === 'parts.scale';
