import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Boxes, LayoutGrid, Lock, PanelRightClose, X } from 'lucide-react';
import { PanelHandle, PanelReopen, usePanelSize } from './PanelResizer';
import { Action } from './Action';
import type { Issue, StageId } from '../core/model/types';
import { useScene, run, select, context, setStage } from '../core/model/store';
import { MachinePanel } from './MachinePicker';
import { ImportSection } from './ImportSection';
import { SamplesSection } from './SamplesSection';
import { InspectSection, PartIssues } from './InspectSection';
import { SelectionInfo, TransformSection } from './TransformSection';
import { BenchSection, benchMode } from './BenchSection';
import { Button } from '../ui/components/button';
import { NumberField } from '../ui/components/number-field';
import { SeverityIcon } from '../ui/components/severity';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/components/tabs';
import { usePlaceSettings, placeSettings, effectiveSpacing, DEFAULT_SPACING, type Rotations } from '../core/place/settings';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { startPreview } from '../core/commands/preview';
import { getCommand } from '../core/commands/registry';
import { useIssues } from '../core/issues/store';
import { STAGES, EDIT_STAGES } from '../core/stages/stages';
import { useDrawerRequest, type Tool } from './drawer';
import { partLabel } from '../core/model/diff';
import { getTechnology } from '../tech';
import { BuildSection } from './CrossSectionChart';
import { ValidateSection, useRelease } from './ValidateSection';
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
  import: 'Click a part to select it, then move it with the arrows or type a position.',
  inspect: 'Select a part to see its checks, repair, scale or cut it.',
  place: 'Select copies to move, lock or label them. Shift+drag in the viewport selects several.',
};

/** Stages where the selection can be edited; Validate and Export review the build. */

/** Tools offered for a selection, per stage; the first one opens. */
const TOOLS: Partial<Record<StageId, Tool[]>> = {
  import: ['move', 'scale'],
  inspect: ['repair', 'scale', 'cut', 'move'],
  place: ['move', 'label', 'scale', 'cut'],
};
const TOOL_LABEL: Record<Tool, string> = { repair: 'Checks', move: 'Move', scale: 'Scale', cut: 'Cut', label: 'Label' };

/**
 * The context panel has the same three parts in every stage: a header (stage, one-line status, Continue),
 * the stage's own body (its sections, then the parts outline), and a selection drawer that opens only
 * while something is selected and holds the tools for it as tabs.
 */
export function ContextPanel({ stage }: { stage: StageId }) {
  const body = useRef<HTMLDivElement>(null);
  // each stage opens at its own top, not at the previous stage's scroll position
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [stage]);
  const label = STAGES.find((s) => s.id === stage)?.label ?? stage;
  const hasParts = useScene((s) => Object.keys(s.build.parts).length > 0);
  const [size, setSize] = usePanelSize();
  if (size.collapsed) return <PanelReopen onOpen={() => setSize({ ...size, collapsed: false })} />;
  return (
    <aside className="panel" aria-label={`${label} panel`} style={{ flexBasis: size.width }}>
      <PanelHandle state={size} set={setSize} />
      <StageHeader stage={stage} label={label} onHide={() => setSize({ ...size, collapsed: true })} />
      <div className="panel-body" ref={body}>
        {benchMode() && <BenchSection />}
        {stage === 'machine' ? <MachinePanel /> : <>
          {stage === 'import' && <ImportSection />}
          {stage === 'inspect' && <InspectSection />}
          {stage === 'place' && <ArrangeSection />}
          {stage === 'place' && <BuildSection />}
          {stage === 'validate' && <ValidateSection />}
          {stage === 'export' && <ExportSection />}
          <PartsSection empty={EMPTY[stage]} stage={stage} />
          {stage === 'import' && <SamplesSection compact={hasParts} />}
        </>}
      </div>
      {EDIT_STAGES.includes(stage) && <SelectionDrawer key={stage} stage={stage} />}
    </aside>
  );
}

/** Stage name, what state it is in, and the way on to the next stage. */
function StageHeader({ stage, label, onHide }: { stage: StageId; label: string; onHide(): void }) {
  const technology = useScene((s) => s.build.technology);
  const shown = getTechnology(technology)?.stages ?? STAGES.map((s) => s.id);
  const order = STAGES.filter((s) => shown.includes(s.id) && s.id !== 'machine');
  const next = stage === 'machine' ? order[0] : order[order.findIndex((s) => s.id === stage) + 1];
  const status = useStageStatus(stage);
  const release = useRelease();
  const primary = stage === 'validate' && release.ready;
  return (
    <header className="panel-head">
      <div className="min-w-0 flex-1">
        <h2>{label}</h2>
        <p className="status" role="status">{status.severity && <SeverityIcon severity={status.severity} className="size-3.5" />}<span>{status.text}</span></p>
      </div>
      {next && <Button size="sm" variant={primary ? 'default' : 'outline'} onClick={() => setStage(next.id)}>{next.label}<ArrowRight /></Button>}
      <Button variant="ghost" size="icon-xs" aria-label="Hide the panel" title="Hide the panel" onClick={onHide}><PanelRightClose /></Button>
    </header>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** One line per stage: what is there and what still needs doing. */
function useStageStatus(stage: StageId): { text: string; severity?: Issue['severity'] } {
  const nParts = useScene((s) => Object.keys(s.build.parts).length);
  const nCopies = useScene((s) => Object.keys(s.build.instances).length);
  const machine = useScene((s) => s.machine);
  const pending = useIssues((s) => s.pending);
  const checkingPlacement = useIssues((s) => s.checkingPlacement);
  const release = useRelease();
  const count = (list: Issue[], sev: Issue['severity']) => list.filter((i) => i.severity === sev).length;
  switch (stage) {
    case 'machine': return { text: `${machine.vendor} ${machine.model}` };
    case 'import': return { text: nParts ? `${plural(nParts, 'part')}, ${plural(nCopies, 'copy', 'copies')}` : 'No parts yet' };
    case 'inspect': {
      if (!nParts) return { text: 'Nothing to check yet' };
      if (pending) return { text: `Checking ${plural(pending, 'part')}…` };
      const mesh = release.checks.find((c) => c.id === 'mesh')?.issues ?? [], e = count(mesh, 'error'), w = count(mesh, 'warning');
      if (e) return { text: `${plural(e, 'error')}${w ? `, ${plural(w, 'warning')}` : ''}`, severity: 'error' };
      if (w) return { text: `${plural(w, 'warning')}, nothing blocking`, severity: 'warning' };
      return { text: 'Every part is ready' };
    }
    case 'place': {
      if (!nCopies) return { text: 'Nothing to place yet' };
      if (checkingPlacement) return { text: 'Checking placement…' };
      const placed = release.checks.find((c) => c.id === 'placement')?.issues ?? [], e = count(placed, 'error'), w = count(placed, 'warning');
      if (e) return { text: `${plural(nCopies, 'copy', 'copies')}, ${plural(e, 'placement error')}`, severity: 'error' };
      if (w) return { text: `${plural(nCopies, 'copy', 'copies')}, ${plural(w, 'spacing warning')}`, severity: 'warning' };
      return { text: `${plural(nCopies, 'copy', 'copies')}, no overlaps` };
    }
    case 'validate':
    case 'export':
      if (!nCopies) return { text: 'Nothing to check yet' };
      if (release.ready) return { text: release.warnings ? `Ready, ${plural(release.warnings, 'warning')}` : 'Ready to export' };
      if (release.running) return { text: 'Checks are still running…' };
      return { text: `${plural(release.errors, 'error')} ${release.errors === 1 ? 'blocks' : 'block'} release`, severity: 'error' };
    default: return { text: '' };
  }
}

/** Tools for the current selection, as tabs. Opens with the stage's main tool; closing it clears the selection. */
function SelectionDrawer({ stage }: { stage: StageId }) {
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const tools = TOOLS[stage] ?? ['move'];
  const [tool, setTool] = useState<Tool>(tools[0]);
  const request = useDrawerRequest();
  // a shortcut or the palette asked for a tab (R = Scale part)
  useEffect(() => { if (request.tool && tools.includes(request.tool)) setTool(request.tool); }, [request.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = selection.filter((id) => instances[id]);
  if (!ids.length) return null;
  const body = (t: Tool) => t === 'repair' ? <PartIssues /> : t === 'move' ? <TransformSection lockable={stage === 'place'} />
    : t === 'scale' ? <ScaleSection /> : t === 'cut' ? <CutSection /> : <LabelSection />;
  return (
    <section className="drawer" aria-label="Selection">
      <div className="drawer-head">
        <div className="min-w-0 flex-1"><SelectionInfo /></div>
        <Button variant="ghost" size="icon-xs" aria-label="Clear selection" title="Clear selection (Esc)" onClick={() => select([])}><X /></Button>
      </div>
      {tools.length === 1 ? body(tools[0]) : (
        <Tabs value={tool} onValueChange={(v) => setTool(v as Tool)}>
          <TabsList aria-label="Tools for the selection">
            {tools.map((t) => <TabsTrigger key={t} value={t}>{TOOL_LABEL[t]}</TabsTrigger>)}
          </TabsList>
          {tools.map((t) => <TabsContent key={t} value={t}>{body(t)}</TabsContent>)}
        </Tabs>
      )}
    </section>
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
  const vol = canNest ? '' : ' Set a build volume first (Machine).';
  return (
    <section aria-label="Placement">
      <h2>Placement</h2>
      {/* The whole build is always the primary action; a selection only adds a narrower, secondary option. */}
      <div className="toolrow">
        <Action size="sm" disabled={!canNest || busy} tip={`Pack every unlocked copy into the whole build volume. The preview keeps improving until you apply.${vol}`}
          onClick={() => void startPreview('build.autoNest', {})}><Boxes />Auto-nest build</Action>
        {n > 0 && <Action variant="outline" size="sm" disabled={!canNest || busy} tip="Pack only the selected copies around the rest"
          onClick={() => void startPreview('build.autoNest', { selectionOnly: true })}>Only {n} selected</Action>}
        <Action variant="outline" size="sm" tip={n ? 'Lay the selected copies out side by side on the plate, one layer' : 'Lay every unlocked copy out side by side on the plate, one layer'}
          onClick={() => void startPreview('instances.arrange', undefined)}><LayoutGrid />{n ? `Arrange ${n}` : 'Arrange on plate'}</Action>
      </div>
      {!canNest && <p className="muted">Auto-nest needs a build volume: pick a machine with a known volume or enter one under Machine.</p>}
      <p className="muted" role="status">{checking ? 'Checking parts for overlaps…' : found ? `${found} overlap or spacing ${found === 1 ? 'problem' : 'problems'}, listed under Issues.` : 'No overlaps; every part keeps the minimum spacing.'}</p>
      <div className="field-row">
        <label htmlFor="min-spacing">Minimum spacing</label>
        {spacing.source === 'machine'
          ? <span>{spacing.value} mm <span className="muted">(machine profile)</span></span>
          : <NumberField id="min-spacing" label="Minimum spacing" unit="mm" size="sm" value={spacing.value} digits={1} step={0.5} min={0} onCommit={(v) => placeSettings.setState({ spacing: v })} />}
      </div>
      {spacing.source === 'user' && <p className="muted">A starting point: the machine profile has no spacing yet ({DEFAULT_SPACING} mm default). Use your material's guidance.</p>}
      <div className="field-row auto">
        <span id="nest-turns" className="text-muted-foreground">Turn parts</span>
        <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="nest-turns" value={rotations}
          onValueChange={(v) => { if (v) placeSettings.setState({ rotations: v as Rotations }); }}>
          <ToggleGroupItem value="all" title="Auto-nest may try all 12 axis-aligned orientations">Any</ToggleGroupItem>
          <ToggleGroupItem value="z-only" title="Turn around Z only (0° and 90°)">On Z</ToggleGroupItem>
          <ToggleGroupItem value="none" title="Keep each part as it is">Keep</ToggleGroupItem>
        </ToggleGroup>
      </div>
    </section>
  );
}

function PartsSection({ empty, stage }: { empty: string; stage: StageId }) {
  const parts = useScene((s) => s.build.parts);
  const instances = useScene((s) => s.build.instances);
  const selection = useScene((s) => s.selection);
  const issues = useIssues((s) => s.issues);
  const list = Object.values(parts);
  const copies = (pid: string) => Object.values(instances).filter((i) => i.partId === pid);
  const editable = EDIT_STAGES.includes(stage);
  // Validate and Export say what to do themselves when the build is empty
  if (list.length === 0 && !empty) return null;
  const worst = (pid: string) => {
    const own = issues.filter((i) => i.partId === pid);
    return own.some((i) => i.severity === 'error') ? 'error' : own.some((i) => i.severity === 'warning') ? 'warning' : undefined;
  };
  const total = Object.keys(instances).length;
  const hint = list.length > 0 && selection.length === 0 ? SELECT_HINT[stage] : undefined;
  return (
    <section aria-label="Parts">
      <div className="flex items-baseline justify-between gap-2">
        <h2>Parts</h2>
        {list.length > 0 && <span className="muted">{plural(list.length, 'part')} · {plural(total, 'copy', 'copies')}</span>}
      </div>
      {list.length === 0 ? <p className="empty">{empty}</p> : (
        <ul className="partlist">{list.map((p) => {
          const own = copies(p.id);
          const locked = own.filter((i) => i.locked).length;
          const picked = own.length > 0 && own.every((i) => selection.includes(i.id));
          const sev = worst(p.id);
          return (
            <li key={p.id} className={picked ? 'picked' : ''}>
              <span className="sev">{sev && <SeverityIcon severity={sev} className="size-3.5" />}</span>
              <button className="name rounded-sm hover:text-accent-text" title={p.name} aria-pressed={picked} onClick={() => select(own.map((i) => i.id))}>{partLabel(p.name)}</button>
              {locked > 0 && <span className="q inline-flex items-center gap-0.5" title={`${locked} locked`} aria-label={`${locked} locked`}><Lock className="size-3" />{locked}</span>}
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
      {hint && <p className="muted">{hint}</p>}
      {import.meta.env.DEV && <div className="toolrow"><Button variant="outline" size="sm" onClick={() => run('debug.addTestBox')}>Add test box</Button></div>}
    </section>
  );
}
