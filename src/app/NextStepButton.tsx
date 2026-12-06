import { useMemo } from 'react';
import { ArrowRight, Wrench, Ruler, LayoutGrid, Crosshair } from 'lucide-react';
import { Button } from '../ui/components/button';
import { useScene, run, select, setStage, scene } from '../core/model/store';
import { useIssues, issuesStore } from '../core/issues/store';
import { startPreview } from '../core/commands/preview';
import { getCommand } from '../core/commands/registry';
import { STAGES } from '../core/stages/stages';
import { getTechnology } from '../tech';
import { autoPlaceDone, nextStep, type NextStep } from '../core/guide/next-step';
import type { StageId } from '../core/model/types';
import { useRelease } from './ValidateSection';
import { showIssue } from './IssuesTray';
import { askFileUnits } from './drawer';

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
      partName: (id) => build.parts[id]?.name ?? 'part',
      autoPlace: autoId && autoCmd && tech?.placement.mode === 'volume-3d' ? { commandId: autoId, label: `${autoCmd.label} build`, done: autoPlaceDone(history, autoId) } : undefined,
    });
  }, [build, stage, issues, release, history]);
}

/** Do the step: stages switch, repair runs, file units are asked on the part card, previewed commands open their preview, issues are shown. */
export function doNextStep(step: NextStep) {
  switch (step.kind) {
    case 'stage': return setStage(step.stage);
    case 'issue': { const i = issuesStore.getState().issues.find((x) => x.id === step.issueId); if (i) showIssue(i); return; }
    case 'command': {
      if (step.commandId === 'parts.repair') return void startPreview('parts.repair', { partIds: step.partIds });
      if (step.commandId === 'parts.setUnits') {
        const b = scene.getState().build;
        select(Object.values(b.instances).filter((x) => step.partIds.includes(x.partId)).map((x) => x.id));
        askFileUnits(); return;
      }
      const cmd = getCommand(step.commandId);
      if (cmd?.stages[0] && !cmd.stages.includes(scene.getState().stage)) setStage(cmd.stages[0]);
      if (cmd?.preview) return void startPreview(step.commandId, {});
      return void run(step.commandId);
    }
  }
}

const ICON = { 'parts.repair': Wrench, 'parts.setUnits': Ruler } as Record<string, typeof Wrench>;

export function NextStepButton({ stage }: { stage: StageId }) {
  const step = useNextStep(stage);
  const previewing = useScene((s) => !!s.preview);
  if (step.kind === 'none' || step.kind === 'wait') return null;
  const Icon = step.kind === 'command' ? ICON[step.commandId] ?? LayoutGrid : step.kind === 'issue' ? Crosshair : undefined;
  // while a preview is open its Apply is the one primary in view
  const primary = !previewing && (step.kind !== 'stage' || step.stage === 'export');
  return (
    <Button size="sm" variant={primary ? 'primary' : 'outline'} data-next-step={step.kind} onClick={() => doNextStep(step)}>
      {Icon && <Icon />}{step.label}{step.kind === 'stage' && <ArrowRight />}
    </Button>
  );
}
