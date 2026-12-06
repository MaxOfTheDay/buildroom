import { useEffect, useMemo, useRef } from 'react';
import { useSettings } from '../core/settings';
import { fmtLength } from '../core/units';
import { LengthField } from './LengthField';
import { Boxes, ChevronDown, LayoutGrid } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { PaneHandle, PaneRail, PaneToggle, sizeForWindow, usePane, type PaneSpec } from './Pane';

// a little narrower on small windows, so the wider parts column doesn't come out of the 3D view
const PANE: PaneSpec = { id: 'panel', min: 300, max: 560, initial: sizeForWindow(0.24, 320, 360), oldDefaults: [360], label: 'panel' };
import { Action } from './Action';
import { lights } from './FixButton';
import type { Issue, StageId } from '../core/model/types';
import { useScene, context } from '../core/model/store';
import { InspectSection } from './InspectSection';
import { BenchSection, benchMode } from './BenchSection';
import { Button } from '../ui/components/button';
import { SeverityIcon } from '../ui/components/severity';
import { usePlaceSettings, setPlaceSettings, effectiveSpacing, DEFAULT_SPACING, type Rotations } from '../core/place/settings';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { startPreview } from '../core/commands/preview';
import { autoNestBlocker } from '../core/commands/ops/nest';
import { useIssues } from '../core/issues/store';
import { STAGES } from '../core/stages/stages';
import { BuildSection } from './CrossSectionChart';
import { ValidateSection, useRelease } from './ValidateSection';
import { ExportSection } from './ExportSection';
import { Actions, Field, Note, Section } from '../ui/components/panel';
import { NextStepButton } from './NextStepButton';

/**
 * The context panel is the build at the current stage: header with status and the way on, then the stage's sections.
 * It never changes with the selection: the selected part, its checks and its tools live under the parts list (PartInspector).
 */
export function ContextPanel({ stage }: { stage: StageId }) {
  const body = useRef<HTMLDivElement>(null);
  // each stage opens at its own top, not at the previous stage's scroll position
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [stage]);
  const label = STAGES.find((s) => s.id === stage)?.label ?? stage;
  const [size, setSize] = usePane(PANE);
  if (size.hidden) return <PaneRail spec={PANE} side="right" state={size} set={setSize} />;
  return (
    <aside className="panel" aria-label={`${label} panel`} style={{ flexBasis: size.size }}>
      <PaneHandle spec={PANE} edge="left" state={size} set={setSize} />
      <PaneToggle spec={PANE} side="right" state={size} set={setSize} />
      <StageHeader stage={stage} label={label} />
      <div className="panel-body" ref={body}>
        {benchMode() && <BenchSection />}
        {stage === 'inspect' && <InspectSection />}
        {stage === 'place' && <ArrangeSection />}
        {stage === 'place' && <BuildSection />}
        {/* Export answers one question: is it ready, and the files. The checks sit above the downloads. */}
        {stage === 'export' && <ValidateSection />}
        {stage === 'export' && <ExportSection />}
      </div>
    </aside>
  );
}

/** Stage name, what state it is in, and the build's next step. */
function StageHeader({ stage, label }: { stage: StageId; label: string }) {
  const status = useStageStatus(stage);
  return (
    <header className="panel-head">
      <div className="min-w-0 flex-1">
        <h2>{label}</h2>
        <p className="status" role="status">{status.severity && <SeverityIcon severity={status.severity} className="size-3.5" />}{status.text && <span>{status.text}</span>}</p>
      </div>
      <NextStepButton stage={stage} />
    </header>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** One line per stage: what is there and what still needs doing. */
function useStageStatus(stage: StageId): { text: string; severity?: Issue['severity'] } {
  const nParts = useScene((s) => Object.keys(s.build.parts).length);
  const nCopies = useScene((s) => Object.keys(s.build.instances).length);
  const pending = useIssues((s) => s.pending);
  const checkingPlacement = useIssues((s) => s.checkingPlacement);
  const release = useRelease();
  switch (stage) {
    case 'import': return { text: nParts ? `${plural(nParts, 'part')}, ${plural(nCopies, 'copy', 'copies')}` : 'No parts yet' };
    // Inspect and Place state what is there; how many problems is the Issues bar's job (one count, one place)
    case 'inspect':
      if (!nParts) return { text: '' }; // empty build: the welcome card says what to do
      if (pending) return { text: `Checking ${plural(pending, 'part')}…` };
      return { text: `${plural(nParts, 'part')} · ${plural(nCopies, 'copy', 'copies')}` };
    case 'place':
      if (!nCopies) return { text: '' };
      if (checkingPlacement) return { text: 'Checking placement…' };
      return { text: plural(nCopies, 'copy', 'copies') };
    case 'validate':
    case 'export':
      if (!nCopies) return { text: '' };
      if (release.ready) return { text: release.warnings ? `Ready, ${plural(release.warnings, 'warning')}` : 'Ready to export' };
      if (release.running) return { text: 'Checks are still running…' };
      return { text: `${plural(release.errors, 'error')} ${release.errors === 1 ? 'blocks' : 'block'} release`, severity: 'error' };
    default: return { text: '' };
  }
}

/** What the Place panel says when auto-nest can't run (technology: the panel isn't shown for it). */
const NEST_BLOCKED: Record<NonNullable<ReturnType<typeof autoNestBlocker>>, string> = {
  technology: 'Auto-nest fills the volume, which this technology does not do.',
  volume: 'Needs a build volume: enter one in Machine details (machine menu in the top bar).',
  nothing: 'Add parts to auto-nest.',
  locked: 'Every copy is locked: unlock one to auto-nest.',
};

function ArrangeSection() {
  useSettings((s) => s.displayUnits);
  const any = useScene((s) => Object.keys(s.build.instances).length > 0);
  const machine = useScene((s) => s.machine);
  const settings = usePlaceSettings((s) => s);
  const spacing = effectiveSpacing(machine, settings);
  const rotations = usePlaceSettings((s) => s.rotations);
  const blocker = useScene(() => autoNestBlocker(context()));
  const canNest = blocker === null;
  const busy = useScene((s) => !!s.preview);
  const instances = useScene((s) => s.build.instances);
  const selection = useScene((s) => s.selection);
  const free = useMemo(() => Object.values(instances).filter((i) => !i.locked).map((i) => i.id), [instances]);
  const picked = useMemo(() => selection.filter((id) => instances[id] && !instances[id].locked), [selection, instances]);
  if (!any) return null;
  const why = blocker ? NEST_BLOCKED[blocker] : '';
  return (
    <Section title="Placement">
      {/* One way to arrange: the whole build by default; a selection is only ever an explicit choice in the menu. Each
          entry says its reach and lights the copies it moves (docs/design-system.md, "Fix buttons"). The stage header
          holds the one primary (the build's next step). */}
      <Actions>
        <span className="inline-flex">
          {canNest
            ? <Action variant="outline" size="sm" disabled={busy} tip="Pack every unlocked copy into the whole build volume. The preview keeps improving until you apply."
                {...lights(free)} onClick={() => void startPreview('build.autoNest', {})}><Boxes />Nest all {free.length}</Action>
            : <Action variant="outline" size="sm" disabled={busy} tip="Lay every unlocked copy out side by side on the plate, one layer"
                {...lights(free)} onClick={() => void startPreview('instances.arrange', { all: true })}><LayoutGrid />Arrange all {free.length}</Action>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon-sm" disabled={busy} aria-label="More ways to arrange" className="-ml-px"><ChevronDown /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {canNest && picked.length > 0 && <DropdownMenuItem {...lights(picked)} onSelect={() => void startPreview('build.autoNest', { selectionOnly: true })}><Boxes />Nest {picked.length} selected around the rest</DropdownMenuItem>}
              <DropdownMenuItem {...lights(free)} onSelect={() => void startPreview('instances.arrange', { all: true })}><LayoutGrid />Arrange all {free.length} on the plate</DropdownMenuItem>
              {picked.length > 0 && <DropdownMenuItem {...lights(picked)} onSelect={() => void startPreview('instances.arrange', undefined)}><LayoutGrid />Arrange {picked.length} selected on the plate</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </Actions>
      {why && <Note>{why}</Note>}
      <Field label="Minimum spacing" htmlFor={spacing.source === 'machine' ? undefined : 'min-spacing'} wide={spacing.source === 'machine'} hintIcon
        hint={spacing.source === 'user' ? `A starting point: the machine profile has no spacing yet (${fmtLength(DEFAULT_SPACING)} default). Use your material's guidance.` : undefined}>
        {spacing.source === 'machine'
          ? <>{fmtLength(spacing.value)} <Note>machine profile</Note></>
          : <LengthField id="min-spacing" label="Minimum spacing" value={spacing.value} digits={1} step={0.5} min={0} onCommit={(v) => void setPlaceSettings({ spacing: v })} />}
      </Field>
      <Field label="Rotation" labelId="nest-turns" wide>
        <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="nest-turns" value={rotations}
          onValueChange={(v) => { if (v) void setPlaceSettings({ rotations: v as Rotations }); }}>
          <ToggleGroupItem value="all" title="Auto-nest may try all 12 axis-aligned orientations">Free</ToggleGroupItem>
          <ToggleGroupItem value="z-only" title="Turn around Z only (0° and 90°)">Z only</ToggleGroupItem>
          <ToggleGroupItem value="none" title="Keep each part as it is">Fixed</ToggleGroupItem>
        </ToggleGroup>
      </Field>
    </Section>
  );
}
