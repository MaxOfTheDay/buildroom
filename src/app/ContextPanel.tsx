import { useEffect, useRef } from 'react';
import type { StageId } from '../core/model/types';
import { useScene, run, select, context } from '../core/model/store';
import { MachinePanel } from './MachinePicker';
import { ImportSection } from './ImportSection';
import { SamplesSection } from './SamplesSection';
import { InspectSection } from './InspectSection';
import { TransformSection } from './TransformSection';
import { BenchSection, benchMode } from './BenchSection';
import { Button } from '../ui/components/button';
import { NumberField } from '../ui/components/number-field';
import { usePlaceSettings, placeSettings, effectiveSpacing, DEFAULT_SPACING, type Rotations } from '../core/place/settings';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { startPreview } from '../core/commands/preview';
import { getCommand } from '../core/commands/registry';
import { useIssues } from '../core/issues/store';
import { BuildSection } from './CrossSectionChart';
import { ValidateSection } from './ValidateSection';
import { ExportSection } from './ExportSection';
import { ScaleSection } from './ScaleSection';
import { CutSection } from './CutSection';
import { LabelSection } from './LabelSection';

const EMPTY: Record<StageId, string> = {
  machine: 'Pick the machine you are preparing this build for.',
  import: 'Drop STL or 3MF files on the viewport to add parts.',
  inspect: 'Import parts and each one is checked for holes, flipped faces and thin walls.',
  support: 'Supports are not needed for this technology.',
  place: 'Import parts first, then set how many copies of each you need.',
  validate: '',
  export: '',
};

/** Shown under the parts list while nothing is selected: what selecting unlocks in this stage. */
const SELECT_HINT: Partial<Record<StageId, string>> = {
  import: 'Click a part to select it; drag the arrows to move it or type a position.',
  inspect: 'Select a part to see its size and checks, scale it or cut it.',
  place: 'Select copies to move, label or lock them. Shift+drag in the viewport selects several.',
};

export function ContextPanel({ stage }: { stage: StageId }) {
  const ref = useRef<HTMLElement>(null);
  // each stage opens at its own top, not at the previous stage's scroll position
  useEffect(() => { if (ref.current) ref.current.scrollTop = 0; }, [stage]);
  return (
    <aside className="panel" aria-label="Context panel" ref={ref}>
      {benchMode() && <BenchSection />}
      {stage === 'machine' ? <MachinePanel /> : <>
        {/* The stage's own section comes first; the selection's details follow it. Validate and Export review
            the build, so they leave the transform out. */}
        {stage === 'import' && <ImportSection />}
        {stage === 'inspect' && <InspectSection />}
        {stage === 'inspect' && <ScaleSection />}
        {stage === 'inspect' && <CutSection />}
        {stage === 'place' && <ArrangeSection />}
        {stage !== 'validate' && stage !== 'export' && <TransformSection />}
        {stage === 'place' && <LabelSection />}
        {stage === 'place' && <BuildSection />}
        {stage === 'validate' && <ValidateSection />}
        {stage === 'export' && <ExportSection />}
        <PartsSection empty={EMPTY[stage]} stage={stage} />
        {stage === 'import' && <SamplesSection />}
      </>}
      <HistorySection />
    </aside>
  );
}

function ArrangeSection() {
  const any = useScene((s) => Object.keys(s.build.instances).length > 0);
  const n = useScene((s) => s.selection.length);
  const machine = useScene((s) => s.machine);
  usePlaceSettings((s) => s.spacing);
  const spacing = effectiveSpacing(machine);
  const checking = useIssues((s) => s.checkingPlacement);
  const rotations = usePlaceSettings((s) => s.rotations);
  const canNest = useScene((s) => !!getCommand('build.autoNest')?.isAvailable(context()));
  const busy = useScene((s) => !!s.preview);
  const found = useIssues((s) => s.issues.filter((i) => i.kind === 'collision' || i.kind === 'spacing').length);
  if (!any) return null;
  return (
    <section>
      <h2>Placement</h2>
      <div className="field-row">
        <label>Minimum spacing</label>
        {spacing.source === 'machine'
          ? <span>{spacing.value} mm <span className="muted">(machine profile)</span></span>
          : <NumberField label="Minimum spacing" unit="mm" size="sm" value={spacing.value} digits={1} step={0.5} min={0} onCommit={(v) => placeSettings.setState({ spacing: v })} />}
      </div>
      {spacing.source === 'user' && <p className="muted">The machine profile has no spacing yet. {DEFAULT_SPACING} mm is a starting point; use your material's guidance.</p>}
      <p className="muted">{checking ? 'Checking parts for overlaps…' : found ? `${found} overlap or spacing ${found === 1 ? 'problem' : 'problems'}, listed under Issues.` : 'No overlaps; every part keeps the minimum spacing.'}</p>
      <p className="muted">Auto-nest may turn parts:</p>
      <ToggleGroup type="single" variant="outline" size="sm" aria-label="What auto-nest may do to orientation" value={rotations}
        onValueChange={(v) => { if (v) placeSettings.setState({ rotations: v as Rotations }); }}>
        <ToggleGroupItem value="all" title="Try all 12 axis-aligned orientations">Any</ToggleGroupItem>
        <ToggleGroupItem value="z-only" title="Turn around Z only (0° and 90°)">Turn on Z</ToggleGroupItem>
        <ToggleGroupItem value="none" title="Keep each part as it is">Keep</ToggleGroupItem>
      </ToggleGroup>
      <p className="muted">{canNest ? 'Auto-nest packs every unlocked copy into the build volume and keeps improving while you look at the preview.' : 'Set a build volume in the Machine stage to pack the build automatically.'}</p>
      {/* The whole build is always the primary action; a selection only adds a narrower, secondary option. */}
      <div className="toolrow">
        <Button size="sm" disabled={!canNest || busy} onClick={() => void startPreview('build.autoNest', {})}>Auto-nest build</Button>
        {n > 0 && <Button variant="outline" size="sm" disabled={!canNest || busy} onClick={() => void startPreview('build.autoNest', { selectionOnly: true })}>Only {n} selected</Button>}
        <Button variant="outline" size="sm" onClick={() => void startPreview('instances.arrange', undefined)}>{n ? `Arrange ${n} on plate` : 'Arrange on plate'}</Button>
      </div>
    </section>
  );
}

function PartsSection({ empty, stage }: { empty: string; stage: StageId }) {
  const parts = useScene((s) => s.build.parts);
  const instances = useScene((s) => s.build.instances);
  const selection = useScene((s) => s.selection);
  const list = Object.values(parts);
  const copies = (pid: string) => Object.values(instances).filter((i) => i.partId === pid);
  const editable = stage === 'place';
  const selLocked = selection.length > 0 && selection.every((id) => instances[id]?.locked);
  // Validate and Export say what to do themselves when the build is empty
  if (list.length === 0 && !empty) return null;
  const hint = list.length > 0 && selection.length === 0 ? SELECT_HINT[stage] : undefined;
  return (
    <section>
      <h2>Parts</h2>
      {list.length === 0 ? <p className="empty">{empty}</p> : (
        <ul className="partlist">{list.map((p) => {
          const own = copies(p.id);
          const locked = own.filter((i) => i.locked).length;
          const picked = own.length > 0 && own.every((i) => selection.includes(i.id));
          return (
            <li key={p.id} className={picked ? 'picked' : ''}>
              <button className="name rounded-sm hover:text-accent-text" title={p.name} onClick={() => select(own.map((i) => i.id))}>{p.name}</button>
              {locked > 0 && <span className="q" title={`${locked} locked`}>{locked} locked</span>}
              {editable ? (
                <span className="qty">
                  <Button variant="outline" size="icon-xs" aria-label={`Fewer ${p.name}`} disabled={own.length <= 1} onClick={() => run('parts.setQuantity', { partId: p.id, quantity: own.length - 1 })}>−</Button>
                  <NumberField label={`Quantity of ${p.name}`} size="sm" className="w-14" value={own.length} digits={0} min={1} max={5000} onCommit={(v) => run('parts.setQuantity', { partId: p.id, quantity: Math.round(v) })} />
                  <Button variant="outline" size="icon-xs" aria-label={`More ${p.name}`} onClick={() => run('parts.setQuantity', { partId: p.id, quantity: own.length + 1 })}>+</Button>
                </span>
              ) : <span className="q">×{own.length}</span>}
            </li>
          );
        })}</ul>
      )}
      {hint && <p className="muted mt-2">{hint}</p>}
      {editable && selection.length > 0 && (
        <div className="toolrow"><Button variant="outline" size="sm" onClick={() => run('instances.setLocked', { ids: selection, locked: !selLocked })}>{selLocked ? 'Unlock selected' : 'Lock selected'} (L)</Button></div>
      )}
      {import.meta.env.DEV && <div className="toolrow"><Button variant="outline" size="sm" onClick={() => run('debug.addTestBox')}>Add test box</Button></div>}
    </section>
  );
}

function HistorySection() {
  const labels = useScene((s) => s.historyLabels);
  if (!labels.length) return null;
  return (
    <section>
      <h2>History</h2>
      <ol className="history">{labels.slice(-12).map((h, i) => <li key={i} className={h.undone ? 'undone' : ''}>{h.label}</li>)}</ol>
    </section>
  );
}
