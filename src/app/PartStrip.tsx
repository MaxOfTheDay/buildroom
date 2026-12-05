import { Copy, Lock, LockOpen, Move, MousePointer2, Rotate3d, Scaling, Scissors, Tag, Trash2, Wrench, type LucideIcon } from 'lucide-react';
import { useScene, run } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { startPreview } from '../core/commands/preview';
import type { StageId } from '../core/model/types';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { formatShortcut } from './palette-format';
import { openTool, closeTool, useDrawerRequest, setEditMode, type Tool } from './drawer';
import type { GizmoMode } from '../viewport/interaction';

/** Part tools that open their settings (with preview) in the context panel. */
export const TOOL_INFO: Record<Tool, { label: string; keys?: string; icon: LucideIcon; stages: StageId[] }> = {
  scale: { label: 'Scale part', keys: 'R', icon: Scaling, stages: ['inspect', 'place'] },
  cut: { label: 'Cut', keys: 'C', icon: Scissors, stages: ['inspect', 'place'] },
  label: { label: 'Label', keys: 'T', icon: Tag, stages: ['place'] },
};
export const TOOLS: Tool[] = ['scale', 'cut', 'label'];
const MODES: [GizmoMode, string, string, LucideIcon][] = [['select', 'Select', 'V', MousePointer2], ['translate', 'Move', 'W', Move], ['rotate', 'Rotate', 'E', Rotate3d]];

/**
 * Modes only, anchored at the viewport's left edge: what a drag does (Select, Move, Rotate) and the part tools
 * that open in the panel with a live preview (Scale, Cut, Label in Place). Tools that do not apply are hidden,
 * not greyed. Instant actions live on the part card (`PartActions`) and in the right-click menu.
 */
export function PartStrip({ stage }: { stage: StageId }) {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const { tool, mode } = useDrawerRequest();
  const ids = selection.filter((id) => build.instances[id]);
  const none = ids.length === 0;

  return (
    <div className="vp-cluster vp-tools" role="toolbar" aria-label="Part tools" aria-orientation="vertical">
      {MODES.map(([m, label, key, Icon]) => (
        <Btn key={m} label={label} keys={key} on={mode === m} onClick={() => setEditMode(m)}><Icon /></Btn>
      ))}
      {!none && TOOLS.filter((t) => TOOL_INFO[t].stages.includes(stage)).map((t) => {
        const info = TOOL_INFO[t];
        return <Btn key={t} label={info.label} keys={info.keys} on={tool === t} onClick={() => (tool === t ? closeTool() : openTool(t))}><info.icon /></Btn>;
      })}
    </div>
  );
}

/** Things done to the selection at once (with undo), on the part card: Repair when there is something to repair, Duplicate, Lock, Remove. */
export function PartActions({ stage }: { stage: StageId }) {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const issues = useIssues((s) => s.issues);
  const ids = selection.filter((id) => build.instances[id]);
  if (!ids.length || !(['inspect', 'place'] as StageId[]).includes(stage)) return null;
  const partIds = [...new Set(ids.map((id) => build.instances[id].partId))];
  const repairable = issues.some((i) => i.fixCommandId === 'parts.repair' && i.partId && partIds.includes(i.partId));
  const allLocked = ids.every((id) => build.instances[id].locked);
  return (
    <div className="part-actions" role="toolbar" aria-label="Part actions">
      {repairable && <Button size="xs" onClick={() => void startPreview('parts.repair', { partIds })}><Wrench />Repair…</Button>}
      <Act label="Duplicate" keys="Mod+D" onClick={() => void run('instances.duplicate')}><Copy /></Act>
      <Act label={allLocked ? 'Unlock' : 'Lock in place'} keys="L" on={allLocked} onClick={() => void run('instances.setLocked', { ids, locked: !allLocked })}>{allLocked ? <Lock /> : <LockOpen />}</Act>
      <Act label="Remove" keys="Delete" onClick={() => void run('instances.delete')}><Trash2 /></Act>
    </div>
  );
}

function Act({ label, keys, on, onClick, children }: { label: string; keys?: string; on?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild><Button variant="outline" size="icon-xs" aria-label={label} aria-pressed={on} onClick={onClick}>{children}</Button></TooltipTrigger>
      <TooltipContent side="bottom">{label}{keys && <Kbd>{formatShortcut(keys)}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}

function Btn({ label, keys, on, disabledWhy, onClick, children }: { label: string; keys?: string; on?: boolean; disabledWhy?: string; onClick(): void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* aria-disabled keeps the tooltip working (a disabled button gets no pointer events) */}
        <Button size="icon-sm" variant="ghost" aria-label={label} aria-pressed={on} aria-keyshortcuts={keys} aria-disabled={!!disabledWhy || undefined}
          onClick={() => { if (!disabledWhy) onClick(); }}
          className="relative text-vp-ink hover:bg-vp-line hover:text-white aria-disabled:opacity-35 aria-disabled:hover:bg-transparent aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary aria-pressed:hover:text-primary-foreground">{children}</Button>
      </TooltipTrigger>
      <TooltipContent side="right">{disabledWhy ? `${label}: ${disabledWhy}` : label}{keys && !disabledWhy && <Kbd>{formatShortcut(keys)}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}
