import { Copy, Lock, LockOpen, Move, MousePointer2, Rotate3d, Scaling, Scissors, Tag, Trash2, Wrench, type LucideIcon } from 'lucide-react';
import { useScene, run } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { startPreview } from '../core/commands/preview';
import type { StageId } from '../core/model/types';
import { Button } from '../ui/components/button';
import { Label } from '../ui/components/label';
import { NumberField } from '../ui/components/number-field';
import { IconButton, Toolbar } from '../ui/components/icon-button';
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
    <Toolbar surface="viewport" orientation="vertical" label="Part tools" className="vp-tools">
      {MODES.map(([m, label, key, Icon]) => (
        <IconButton key={m} surface="viewport" tooltipSide="right" label={label} keys={key} pressed={mode === m} icon={<Icon />} onClick={() => setEditMode(m)} />
      ))}
      {!none && TOOLS.filter((t) => TOOL_INFO[t].stages.includes(stage)).map((t) => {
        const info = TOOL_INFO[t];
        return <IconButton key={t} surface="viewport" tooltipSide="right" label={info.label} keys={info.keys} pressed={tool === t} icon={<info.icon />} onClick={() => (tool === t ? closeTool() : openTool(t))} />;
      })}
    </Toolbar>
  );
}

/**
 * Things done to the selection at once (with undo), on the part card: Copies (one part selected), Repair when there is
 * something to repair, Duplicate, Lock, Remove. Copies live here, not in the parts list: setting them is secondary.
 */
export function PartActions({ stage }: { stage: StageId }) {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const issues = useIssues((s) => s.issues);
  const ids = selection.filter((id) => build.instances[id]);
  if (!ids.length || !(['inspect', 'place'] as StageId[]).includes(stage)) return null;
  const partIds = [...new Set(ids.map((id) => build.instances[id].partId))];
  const repairable = issues.some((i) => i.fixCommandId === 'parts.repair' && i.partId && partIds.includes(i.partId));
  const allLocked = ids.every((id) => build.instances[id].locked);
  const partId = partIds.length === 1 ? partIds[0] : undefined;
  const copies = partId ? Object.values(build.instances).filter((i) => i.partId === partId).length : 0;
  return (
    <div className="part-actions" role="toolbar" aria-label="Part actions">
      {partId && (
        <div className="flex items-center gap-2">
          <Label htmlFor="part-copies" className="text-xs font-normal text-muted-foreground">Copies</Label>
          <NumberField id="part-copies" label="Copies" size="sm" className="w-14" value={copies} digits={0} min={1} max={5000}
            onCommit={(v) => void run('parts.setQuantity', { partId, quantity: Math.round(v) })} />
        </div>
      )}
      {repairable && <Button size="xs" onClick={() => void startPreview('parts.repair', { partIds })}><Wrench />Repair…</Button>}
      <IconButton label="Duplicate" keys="Mod+D" icon={<Copy />} onClick={() => void run('instances.duplicate')} />
      <IconButton label={allLocked ? 'Unlock' : 'Lock'} keys="L" pressed={allLocked} icon={allLocked ? <Lock /> : <LockOpen />} onClick={() => void run('instances.setLocked', { ids, locked: !allLocked })} />
      <IconButton label="Remove" keys="Delete" icon={<Trash2 />} onClick={() => void run('instances.delete')} />
    </div>
  );
}
