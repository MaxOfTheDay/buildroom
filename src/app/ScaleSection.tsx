import { useEffect, useState } from 'react';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import { Button } from '../ui/components/button';
import { NumberField } from '../ui/components/number-field';
import { Actions, AxisFields, CheckField, Section } from '../ui/components/panel';
import { ToolPanel } from '../ui/components/tool-panel';
import { applyTool, cancelTool, useToolPreview } from './tool-preview';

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
  const key = partIds.map((p) => `${p}:${parts[p]?.meshId}`).join(','); // applying a scale makes a new mesh: start again from 100 %
  // a new selection starts from 100 %; leaving it drops a running scale preview
  useEffect(() => { setPct([100, 100, 100]); return () => { if (scenePreviewIsScale()) cancelPreview(); }; }, [key]);
  if (!partIds.length) return null;

  const show = (next: F) => {
    setPct(next);
    if (next.every((v) => v === 100)) { if (scenePreviewIsScale()) cancelPreview(); return; }
    void startPreview('parts.scale', { partIds, factors: next.map((v) => v / 100) as F });
  };
  const setAxis = (k: number, v: number) => show(uniform ? [v, v, v] : (pct.map((x, j) => (j === k ? v : x)) as F));

  const copies = Object.values(instances).filter((i) => partIds.includes(i.partId)).length;
  const status = preview ? preview.message : 'Enter a percentage to see the result.';

  return (
    <ToolPanel status={status} busy={!!preview?.loading} applyDisabled={!preview} onApply={() => void applyTool()} onCancel={cancelTool}>
      <Section title="Scale part" titleHidden hint={`Changes the part itself, so all ${copies} ${copies === 1 ? 'copy' : 'copies'} follow. Use it for shrinkage compensation; a file without units is fixed with File units on the part card.`}>
        <AxisFields label="Scale" unit="%">
          {[0, 1, 2].map((k) => <NumberField key={k} size="sm" prefix={'XYZ'[k]} label={`Scale ${'XYZ'[k]} in percent`} value={pct[k]} digits={2} step={0.1} min={0.1} max={100000} onCommit={(v) => setAxis(k, v)} />)}
        </AxisFields>
        <CheckField id="scale-uniform" label="Same on every axis" checked={uniform} onCheckedChange={setUniform} />
        {preview && <Actions><Button size="sm" variant="ghost" onClick={() => show([100, 100, 100])}>Reset</Button></Actions>}
      </Section>
    </ToolPanel>
  );
}

const scenePreviewIsScale = () => scene.getState().preview?.commandId === 'parts.scale';
