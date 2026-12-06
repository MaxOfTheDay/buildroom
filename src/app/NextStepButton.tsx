import { useMemo } from 'react';
import { useSettings } from '../core/settings';
import { fmtLengths } from '../core/units';
import { meshes } from '../geometry/client';
import { setHover } from '../core/model/hover';
import { FILE_UNITS, FILE_UNIT_LABEL, MM, fileUnits } from '../core/commands/ops/units';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuShortcut, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { activeInteraction, activeViewport } from './ViewportHost';
import { setMachineDetailsOpen } from './machine-details';
import { ArrowRight, Wrench, Ruler, LayoutGrid, Crosshair } from 'lucide-react';
import { Button } from '../ui/components/button';
import { useScene, run, setStage, scene } from '../core/model/store';
import { useIssues, issuesStore } from '../core/issues/store';
import { startPreview } from '../core/commands/preview';
import { getCommand } from '../core/commands/registry';
import { STAGES } from '../core/stages/stages';
import { getTechnology } from '../tech';
import { autoPlaceDone, nextStep, type NextStep } from '../core/guide/next-step';
import type { StageId } from '../core/model/types';
import { useRelease } from './ValidateSection';
import { showIssue, ISSUE_ROOM } from './IssuesTray';
import { partLabel } from '../core/model/diff';
import { repairIssues, repairTarget, unitsTarget, type FixTarget } from '../core/issues/fix-target';
import { FixButton, runFix } from './FixButton';

/** The build's next step (src/core/guide/next-step.ts), shown as the stage header's one primary button. */
export function useNextStep(stage: StageId): NextStep {
  const build = useScene((s) => s.build);
  const history = useScene((s) => s.historyLabels);
  const issues = useIssues((s) => s.issues);
  const release = useRelease();
  return useMemo(() => {
    const tech = getTechnology(build.technology);
    const stages = tech?.stages ?? STAGES.map((s) => s.id);
    const autoId = tech?.placement.autoPlaceCommandId;
    const autoCmd = autoId ? getCommand(autoId) : undefined;
    return nextStep({
      build, stage, stages, issues, release,
      stageLabel: (s) => STAGES.find((x) => x.id === s)?.label ?? s,
      partName: (id) => partLabel(build.parts[id]?.name ?? 'part'),
      // says its reach: every unlocked copy ("Nest all 10"), as the Place panel does
      autoPlace: autoId && autoCmd && tech?.placement.mode === 'volume-3d' ? { commandId: autoId, label: `Nest all ${Object.values(build.instances).filter((x) => !x.locked).length}`, done: autoPlaceDone(history, autoId) } : undefined,
    });
  }, [build, stage, issues, release, history]);
}

/** Do the step: stages switch, repair runs, previewed commands open their preview, issues are shown (file units ask at the button: UnitsStep). */
export function doNextStep(step: NextStep) {
  switch (step.kind) {
    case 'stage': return setStage(step.stage);
    case 'machine': return setMachineDetailsOpen(true);
    case 'issue': { const i = issuesStore.getState().issues.find((x) => x.id === step.issueId); if (i) showIssue(i); return; }
    case 'command': {
      if (step.target && step.commandId !== 'parts.repair') return runFix(step.target);
      if (step.commandId === 'parts.repair') return void startPreview('parts.repair', { partIds: step.partIds });
      const cmd = getCommand(step.commandId);
      if (cmd?.stages[0] && !cmd.stages.includes(scene.getState().stage)) setStage(cmd.stages[0]);
      if (cmd?.preview) return void startPreview(step.commandId, {});
      return void run(step.commandId);
    }
  }
}

const ICON = { 'parts.repair': Wrench, 'parts.setUnits': Ruler } as Record<string, typeof Wrench>;

/** What a command step will change, for its hover card and the copies it lights (docs/design-system.md, "Fix buttons"). */
export function useStepTarget(step: NextStep): FixTarget | undefined {
  const build = useScene((s) => s.build);
  const issues = useIssues((s) => s.issues);
  return useMemo(() => {
    if (step.kind !== 'command') return undefined;
    if (step.target) return step.target;
    if (step.commandId === 'parts.repair') return repairTarget(build, repairIssues(issues, true).filter((i) => step.partIds.includes(i.partId!)));
    if (step.commandId === 'parts.setUnits' && step.partIds[0]) return unitsTarget(build, step.partIds[0], issues.find((i) => i.kind === 'units' && i.partId === step.partIds[0])?.detail);
    return undefined;
  }, [step, build, issues]);
}

export function NextStepButton({ stage }: { stage: StageId }) {
  const step = useNextStep(stage);
  const target = useStepTarget(step);
  const previewing = useScene((s) => !!s.preview);
  if (step.kind === 'none' || step.kind === 'wait') return null;
  const Icon = step.kind === 'command' ? ICON[step.commandId] ?? LayoutGrid : step.kind === 'issue' ? Crosshair : undefined;
  // while a preview is open its Apply is the one primary in view
  const primary = !previewing && (step.kind !== 'stage' || step.stage === 'export');
  if (step.kind === 'command' && step.commandId === 'parts.setUnits' && step.partIds[0]) return <UnitsStep partId={step.partIds[0]} label={step.label} primary={primary} />;
  if (target) {
    return (
      <FixButton size="sm" variant={primary ? 'primary' : 'outline'} data-next-step={step.kind} target={target} run={() => doNextStep(step)}
        note={target.commandId === 'parts.repair' ? 'Opens a preview first. Other parts don’t change.' : undefined}>
        {Icon && <Icon />}{step.label}
      </FixButton>
    );
  }
  return (
    <Button size="sm" variant={primary ? 'primary' : 'outline'} data-next-step={step.kind} onClick={() => doNextStep(step)}>
      {Icon && <Icon />}{step.label}{step.kind === 'stage' && <ArrowRight />}
    </Button>
  );
}

/**
 * "Set units of …" asks at the button: the choice opens right there, each unit with the size it gives, while the
 * view frames and lights the part it is about (no selection is made, so nothing is left behind for the next stage).
 */
function UnitsStep({ partId, label, primary }: { partId: string; label: string; primary: boolean }) {
  useSettings((s) => s.displayUnits);
  const part = useScene((s) => s.build.parts[partId]);
  const now = part && fileUnits(part);
  const info = part ? meshes.info(part.meshId) : undefined;
  if (!part || !now) return null;
  const size = (u: keyof typeof MM) => info ? fmtLengths(info.bounds.max.map((v, k) => (v - info.bounds.min[k]) * MM[u] / MM[now]), 1) : '';
  const look = (open: boolean) => {
    setHover(open ? { part: partId } : {});
    if (!open || !activeViewport || !activeInteraction) return;
    const ids = Object.values(scene.getState().build.instances).filter((i) => i.partId === partId).map((i) => i.id);
    activeViewport.frameBox(activeInteraction.boxOf(ids), ISSUE_ROOM);
  };
  return (
    <DropdownMenu onOpenChange={look}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant={primary ? 'primary' : 'outline'} data-next-step="command"><Ruler />{label}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuLabel>The file has no units. It was modelled in</DropdownMenuLabel>
        {FILE_UNITS.map((u) => (
          <DropdownMenuItem key={u} onSelect={() => void run('parts.setUnits', { partIds: [partId], units: u })}>
            {FILE_UNIT_LABEL[u]}{u === now ? ' (as read now)' : ''}<DropdownMenuShortcut>{size(u)}</DropdownMenuShortcut>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
