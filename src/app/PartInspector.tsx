import { useEffect, useRef } from 'react';
import { ChevronLeft, Pencil } from 'lucide-react';
import { useScene } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { EDIT_STAGES } from '../core/stages/stages';
import type { StageId } from '../core/model/types';
import { Badge } from '../ui/components/badge';
import { Button } from '../ui/components/button';
import { Hint } from '../ui/components/hint';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { useDrawerRequest, closeTool, startRename, useRename, type Tool } from './drawer';
import { RenameField } from './RenameField';
import { TOOL_INFO, PartActions } from './PartStrip';
import { PartIssues } from './InspectSection';
import { TransformSection, useSelectionSummary } from './TransformSection';
import { ScaleSection } from './ScaleSection';
import { CutSection } from './CutSection';
import { LabelSection } from './LabelSection';

/** The part tool open for the selection in this stage, if any (Scale, Cut, Label). */
export function useOpenTool(stage: StageId): Tool | undefined {
  const { tool } = useDrawerRequest();
  const hasSelection = useScene((s) => s.selection.some((id) => s.build.instances[id]));
  return tool && hasSelection && EDIT_STAGES.includes(stage) && TOOL_INFO[tool].stages.includes(stage) ? tool : undefined;
}

/**
 * The selected part(s), under the parts list: the part card, its checks and the numeric transform while Move or
 * Rotate is on; or, once a part tool is picked, that tool ("Bell › Cut"). The right panel never shows the part.
 */
export function PartInspector({ stage }: { stage: StageId }) {
  const tool = useOpenTool(stage);
  const sum = useSelectionSummary();
  if (!sum) return null;
  return (
    <section className="inspector" aria-label={tool ? `${sum.title}: ${TOOL_INFO[tool].label}` : 'Selected part'}>
      {tool ? <ToolView tool={tool} title={sum.title} /> : <div className="inspector-body"><PartCard stage={stage} /></div>}
    </section>
  );
}

/** One tool for the selection: back, "Part › Tool", then its settings. Esc goes back. */
function ToolView({ tool, title }: { tool: Tool; title: string }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, [tool]);
  const body = tool === 'scale' ? <ScaleSection /> : tool === 'cut' ? <CutSection /> : <LabelSection />;
  return <>
    <header className="inspector-head">
      <Button ref={back} variant="ghost" size="icon-xs" aria-label={`Back to ${title}`} title="Back (Esc)" onClick={closeTool}><ChevronLeft /></Button>
      <h2 className="truncate"><span className="crumb">{title} ›</span> {TOOL_INFO[tool].label}</h2>
    </header>
    {/* Esc goes back through the global shortcut (cancels a running preview first) */}
    <div className="inspector-body tool-body">{body}</div>
  </>;
}

/**
 * Name (rename with ✎ or F2), size, facts behind ⓘ, a units chip only when the file had none, and the
 * part's instant actions. Then its problems, and the numeric position while Move or Rotate is on.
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
    <div className="part-card">
      <div className="part-card-head">
        {rename.partId && rename.partId === partIds && rename.where === 'card' ? <RenameField partId={partIds} className="flex-1" /> : <>
          <Tooltip>
            <TooltipTrigger asChild><h2 className="truncate">{sum.title}</h2></TooltipTrigger>
            <TooltipContent side="right">{sum.title}</TooltipContent>
          </Tooltip>
          {single && <Button variant="ghost" size="icon-xs" aria-label="Rename part" title="Rename (F2)" onClick={() => startRename(partIds, 'card')}><Pencil /></Button>}
        </>}
        {sum.facts.length > 0 && <Hint>{sum.facts.join(' · ')}</Hint>}
      </div>
      <p className="muted">{sum.size}</p>
      {sum.units && <Badge variant="outline" className="part-card-units" title={sum.units.text}>{sum.units.chip}</Badge>}
      <PartActions stage={stage} />
    </div>
    {hasIssues && <PartIssues />}
    {EDIT_STAGES.includes(stage) && mode !== 'select' && <TransformSection lockable={stage === 'place'} />}
  </>;
}
