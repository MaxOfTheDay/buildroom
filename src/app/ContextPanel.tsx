import { useEffect, useRef } from 'react';
import { useSettings } from '../core/settings';
import { fmtLength } from '../core/units';
import { LengthField } from './LengthField';
import { ArrowRight, Boxes, ChevronLeft, LayoutGrid, PanelRightClose, Pencil } from 'lucide-react';
import { PanelReopen } from './PanelResizer';
import { PaneHandle, usePane, type PaneSpec } from './Pane';

const PANE: PaneSpec = { id: 'panel', min: 300, max: 560, initial: 360, label: 'panel' };
import { Action } from './Action';
import type { Issue, StageId } from '../core/model/types';
import { useScene, context, setStage } from '../core/model/store';
import { MachinePanel } from './MachinePicker';
import { InspectSection, PartIssues } from './InspectSection';
import { Badge } from '../ui/components/badge';
import { TransformSection, useSelectionSummary } from './TransformSection';
import { BenchSection, benchMode } from './BenchSection';
import { Button } from '../ui/components/button';
import { SeverityIcon } from '../ui/components/severity';
import { usePlaceSettings, setPlaceSettings, effectiveSpacing, DEFAULT_SPACING, type Rotations } from '../core/place/settings';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { startPreview } from '../core/commands/preview';
import { autoNestBlocker } from '../core/commands/ops/nest';
import { useIssues } from '../core/issues/store';
import { STAGES, EDIT_STAGES } from '../core/stages/stages';
import { useDrawerRequest, closeTool, startRename, useRename, type Tool } from './drawer';
import { RenameField } from './RenameField';
import { toolLabel, toolApplies, PartActions } from './PartStrip';
import { getTechnology } from '../tech';
import { BuildSection } from './CrossSectionChart';
import { ValidateSection, useRelease } from './ValidateSection';
import { PartCopies } from './PartCopies';
import { ExportSection } from './ExportSection';
import { ScaleSection } from './ScaleSection';
import { CutSection } from './CutSection';
import { Hint } from '../ui/components/hint';
import { LabelSection } from './LabelSection';
import { NextStepButton } from './NextStepButton';

/**
 * The context panel shows one thing at a time: the stage (header with status and Continue, its sections,
 * the parts outline) or, once a tool is picked from the part toolbar, that tool for the selection.
 */
export function ContextPanel({ stage }: { stage: StageId }) {
  const body = useRef<HTMLDivElement>(null);
  // each stage opens at its own top, not at the previous stage's scroll position
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [stage]);
  const label = STAGES.find((s) => s.id === stage)?.label ?? stage;
  const [size, setSize] = usePane(PANE);
  const { tool } = useDrawerRequest();
  const hasSelection = useScene((s) => s.selection.some((id) => s.build.instances[id]));
  const toolOpen = !!tool && hasSelection && EDIT_STAGES.includes(stage) && toolApplies(tool);
  if (size.hidden) return <PanelReopen onOpen={() => setSize({ ...size, hidden: false })} />;
  return (
    <aside className="panel" aria-label={`${label} panel`} style={{ flexBasis: size.size }}>
      <PaneHandle spec={PANE} edge="left" state={size} set={setSize} />
      {toolOpen ? <ToolView tool={tool} stage={stage} onHide={() => setSize({ ...size, hidden: true })} /> : <>
      <StageHeader stage={stage} label={label} onHide={() => setSize({ ...size, hidden: true })} />
      <div className="panel-body" ref={body}>
        {benchMode() && <BenchSection />}
        {stage === 'machine' ? <MachinePanel /> : <>
          <PartCard stage={stage} />
          {stage === 'inspect' && <InspectSection />}
          {stage === 'place' && <ArrangeSection />}
          {stage === 'place' && <BuildSection />}
          {stage === 'validate' && <ValidateSection />}
          {stage === 'export' && <ExportSection />}
        </>}
      </div>
      </>}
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
      {stage === 'machine' ? next && <Button size="sm" variant={primary ? 'primary' : 'outline'} onClick={() => setStage(next.id)}>{next.label}<ArrowRight /></Button>
        : <NextStepButton stage={stage} />}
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

/** The panel as one tool for the selection: back to the stage, the tool's title and size, then its settings. */
function ToolView({ tool, stage, onHide }: { tool: Tool; stage: StageId; onHide(): void }) {
  const sum = useSelectionSummary();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, [tool]);
  const body = tool === 'scale' ? <ScaleSection /> : tool === 'cut' ? <CutSection /> : <LabelSection />;
  return <>
    <header className="panel-head">
      <Button ref={back} variant="ghost" size="icon-xs" aria-label={`Back to ${STAGES.find((s) => s.id === stage)?.label ?? 'the stage'}`} title="Back (Esc)" onClick={closeTool}><ChevronLeft /></Button>
      <div className="min-w-0 flex-1">
        <h2 className="truncate"><span className="crumb">{STAGES.find((s) => s.id === stage)?.label} ›</span> {toolLabel(tool)}</h2>
        <p className="status truncate" title={sum ? [sum.size, ...sum.facts, sum.units?.text].filter(Boolean).join(' · ') : undefined}>{sum ? `${sum.title} · ${sum.size}` : ''}</p>
      </div>
      <Button variant="ghost" size="icon-xs" aria-label="Hide the panel" title="Hide the panel" onClick={onHide}><PanelRightClose /></Button>
    </header>
    <div className="panel-body tool-body" onKeyDown={(e) => { if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) { e.stopPropagation(); closeTool(); } }}>{body}</div>
  </>;
}

/**
 * The selected part's card, first in the panel: name, size and copies; file, volume and triangles behind ⓘ;
 * a units chip only when the file had none. Then its problems, and the numeric position while Move or Rotate is on.
 */
function PartCard({ stage }: { stage: StageId }) {
  const sum = useSelectionSummary();
  const { mode } = useDrawerRequest();
  const partIds = useScene((s) => [...new Set(s.selection.map((id) => s.build.instances[id]?.partId).filter(Boolean))].join(','));
  const single = !!partIds && !partIds.includes(',');
  const hasIssues = useIssues((s) => single && s.issues.some((i) => i.partId === partIds));
  const rename = useRename();
  if (!sum) return null;
  return <>
    <section className="part-card" aria-label="Selected part">
      <div className="part-card-head">
        {rename.partId && rename.partId === partIds && rename.where === 'card' ? <RenameField partId={partIds} className="flex-1" /> : <>
          <h2 className="truncate" title={sum.title} onDoubleClick={() => { if (single) startRename(partIds, 'card'); }}>{sum.title}</h2>
          {single && <Button variant="ghost" size="icon-xs" aria-label="Rename part" title="Rename (F2)" onClick={() => startRename(partIds, 'card')}><Pencil /></Button>}
        </>}
        {sum.facts.length > 0 && <Hint>{sum.facts.join(' · ')}</Hint>}
      </div>
      <div className="part-card-meta"><p className="muted">{sum.size}</p><PartCopies stage={stage} /></div>
      {sum.units && <Badge variant="outline" className="part-card-units" title={sum.units.text}>{sum.units.chip}</Badge>}
      <PartActions />
    </section>
    {hasIssues && <PartIssues />}
    {EDIT_STAGES.includes(stage) && mode !== 'select' && <TransformSection lockable={stage === 'place'} />}
  </>;
}

/** What the Place panel says when auto-nest can't run (technology: the panel isn't shown for it). */
const NEST_BLOCKED: Record<NonNullable<ReturnType<typeof autoNestBlocker>>, string> = {
  technology: 'Auto-nest fills the volume, which this technology does not do.',
  volume: 'Needs a build volume: set one under Machine.',
  nothing: 'Add parts to auto-nest.',
  locked: 'Every copy is locked: unlock one to auto-nest.',
};

function ArrangeSection() {
  useSettings((s) => s.displayUnits);
  const any = useScene((s) => Object.keys(s.build.instances).length > 0);
  const n = useScene((s) => s.selection.length);
  const machine = useScene((s) => s.machine);
  const settings = usePlaceSettings((s) => s);
  const spacing = effectiveSpacing(machine, settings);
  const checking = useIssues((s) => s.checkingPlacement);
  const rotations = usePlaceSettings((s) => s.rotations);
  const blocker = useScene(() => autoNestBlocker(context()));
  const canNest = blocker === null;
  const busy = useScene((s) => !!s.preview);
  const found = useIssues((s) => s.issues.filter((i) => i.kind === 'collision' || i.kind === 'spacing').length);
  if (!any) return null;
  const why = blocker ? NEST_BLOCKED[blocker] : '';
  return (
    <section aria-label="Placement">
      <h2>Placement</h2>
      {/* The stage header holds the one primary (the build's next step); a selection only adds a narrower option. */}
      <div className="toolrow">
        <Action variant="outline" size="sm" disabled={!canNest || busy} tip={`Pack every unlocked copy into the whole build volume. The preview keeps improving until you apply.${why ? ` ${why}` : ''}`}
          onClick={() => void startPreview('build.autoNest', {})}><Boxes />Auto-nest build</Action>
        {n > 0 && <Action variant="outline" size="sm" disabled={!canNest || busy} tip="Pack only the selected copies around the rest"
          onClick={() => void startPreview('build.autoNest', { selectionOnly: true })}>Only {n} selected</Action>}
        <Action variant="outline" size="sm" tip={n ? 'Lay the selected copies out side by side on the plate, one layer' : 'Lay every unlocked copy out side by side on the plate, one layer'}
          onClick={() => void startPreview('instances.arrange', undefined)}><LayoutGrid />{n ? `Arrange ${n}` : 'Arrange on plate'}</Action>
      </div>
      {why && <p className="muted">{why}</p>}
      <p className="muted" role="status">{checking ? 'Checking parts for overlaps…' : found ? `${found} overlap or spacing ${found === 1 ? 'problem' : 'problems'}` : 'No overlaps, spacing kept.'}</p>
      <div className="field-row">
        <label htmlFor="min-spacing" className="inline-flex items-center gap-1">Minimum spacing{spacing.source === 'user' && <Hint>A starting point: the machine profile has no spacing yet ({fmtLength(DEFAULT_SPACING)} default). Use your material's guidance.</Hint>}</label>
        {spacing.source === 'machine'
          ? <span>{fmtLength(spacing.value)} <span className="muted">(machine profile)</span></span>
          : <LengthField id="min-spacing" label="Minimum spacing" size="sm" value={spacing.value} digits={1} step={0.5} min={0} onCommit={(v) => void setPlaceSettings({ spacing: v })} />}
      </div>
      <div className="field-row auto">
        <span id="nest-turns" className="text-muted-foreground">Turn parts</span>
        <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="nest-turns" value={rotations}
          onValueChange={(v) => { if (v) void setPlaceSettings({ rotations: v as Rotations }); }}>
          <ToggleGroupItem value="all" title="Auto-nest may try all 12 axis-aligned orientations">Any</ToggleGroupItem>
          <ToggleGroupItem value="z-only" title="Turn around Z only (0° and 90°)">On Z</ToggleGroupItem>
          <ToggleGroupItem value="none" title="Keep each part as it is">Keep</ToggleGroupItem>
        </ToggleGroup>
      </div>
    </section>
  );
}
