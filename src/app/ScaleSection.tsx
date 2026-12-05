import { useEffect, useState } from 'react';
import { scene, useScene } from '../core/model/store';
import { startPreview, cancelPreview } from '../core/commands/preview';
import { Button } from '../ui/components/button';
import { NumberField } from '../ui/components/number-field';
import { Checkbox } from '../ui/components/checkbox';
import { Label } from '../ui/components/label';
import { Hint } from '../ui/components/hint';
import { useIssues } from '../core/issues/store';

type F = [number, number, number];

/**
 * Scale the geometry of the selected parts (all their copies): shrinkage compensation per axis
 * or a unit fix. Every change shows a live preview; Apply and Cancel sit in the preview bar.
 */
export function ScaleSection() {
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const parts = useScene((s) => s.build.parts);
  const preview = useScene((s) => s.preview);
  const tinyParts = useIssues((s) => s.issues.filter((i) => i.kind === 'units').map((i) => i.partId).join(','));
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

  // parts read as inches because the file had no units (Settings): offer the way back
  const readAsInches = partIds.every((p) => parts[p]?.unitsDetected === 'unknown' && parts[p]?.unitsAssumed === 'in');
  const copies = Object.values(instances).filter((i) => partIds.includes(i.partId)).length;

  return (
    <section>
      <h2>Scale part</h2>
      <Hint corner>Changes the part itself, so all {copies} {copies === 1 ? 'copy' : 'copies'} follow. Use it for shrinkage compensation or a file in the wrong units.</Hint>
      <div className="xyz">
        <span /><span>X</span><span>Y</span><span>Z</span>
        <span>Scale</span>
        {[0, 1, 2].map((k) => <NumberField key={k} size="sm" label={`Scale ${'XYZ'[k]} in percent`} unit="%" value={pct[k]} digits={2} step={0.1} min={0.1} max={100000} onCommit={(v) => setAxis(k, v)} />)}
      </div>
      <div className="mt-2 flex items-center gap-2"><Checkbox id="scale-uniform" checked={uniform} onCheckedChange={(c) => setUniform(c === true)} /><Label htmlFor="scale-uniform" className="text-xs font-normal text-muted-foreground">Same on every axis</Label></div>
      <div className="toolrow mt-2">
        {readAsInches
          ? <Button size="sm" variant="outline" onClick={() => show([100 / 25.4, 100 / 25.4, 100 / 25.4])}>Read as millimetres</Button>
          : <Button size="sm" variant={!preview && partIds.some((p) => tinyParts.split(',').includes(p)) ? 'primary' : 'outline'} onClick={() => show([2540, 2540, 2540])}>From inches</Button>}
        <Button size="sm" variant="outline" onClick={() => show([1000, 1000, 1000])}>From centimetres</Button>
        {preview?.commandId === 'parts.scale' && <Button size="sm" variant="ghost" onClick={() => show([100, 100, 100])}>Reset</Button>}
      </div>
    </section>
  );
}

const scenePreviewIsScale = () => scene.getState().preview?.commandId === 'parts.scale';
