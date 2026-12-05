import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three/webgpu';
import { Copy, Lock, LockOpen, Move3d, Scaling, Scissors, Tag, Trash2, Wrench, type LucideIcon } from 'lucide-react';
import { useScene, run } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import type { StageId } from '../core/model/types';
import { Icon } from '../ui/icons';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { formatShortcut } from './palette-format';
import { openTool, closeTool, useDrawerRequest, type Tool } from './drawer';
import { useSelectionSummary } from './TransformSection';
import type { Viewport } from '../viewport/viewport';
import type { Interaction } from '../viewport/interaction';

/** Tools offered for a selection per edit stage, in toolbar order. Each opens in the context panel. */
export const STAGE_TOOLS: Partial<Record<StageId, Tool[]>> = {
  import: ['move', 'scale'],
  inspect: ['repair', 'move', 'scale', 'cut'],
  place: ['move', 'label', 'scale', 'cut'],
};
export const TOOL_INFO: Record<Tool, { label: string; keys?: string; icon: LucideIcon | 'inspect' }> = {
  repair: { label: 'Checks', icon: 'inspect' },
  move: { label: 'Position and rotation', icon: Move3d },
  scale: { label: 'Scale part', keys: 'R', icon: Scaling },
  cut: { label: 'Cut', icon: Scissors },
  label: { label: 'Label', icon: Tag },
};

const GAP = 12, MARGIN = 8;

/**
 * Tools for the selection, floating next to it: the eye is on the part, so the tools are too.
 * Choosing a tool turns the context panel into that tool; the quick actions run at once.
 */
export function PartToolbar({ vp, inter, stage }: { vp: Viewport; inter: Interaction; stage: StageId }) {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const issues = useIssues((s) => s.issues);
  const { tool } = useDrawerRequest();
  const sum = useSelectionSummary();
  const bar = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; top: number; bottom: number }>();
  const [pos, setPos] = useState<{ left: number; top: number }>();
  const ids = selection.filter((id) => build.instances[id]);

  // follow the selection on screen: centre above its projected box
  useEffect(() => {
    if (!ids.length) { setAnchor(undefined); return; }
    const box = inter.selectionBox();
    if (box.isEmpty()) { setAnchor(undefined); return; }
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z));
    let last = '';
    const update = () => {
      const w = vp.container.clientWidth, h = vp.container.clientHeight;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const c of corners) {
        const v = c.clone().project(vp.camera);
        const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const next = { x: Math.round((x0 + x1) / 2), top: Math.round(y0), bottom: Math.round(y1) };
      const key = `${next.x},${next.top},${next.bottom}`;
      if (key !== last) { last = key; setAnchor(next); }
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [vp, inter, build, selection]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep it inside the viewport: above the selection, else below it, else at the top edge
  useLayoutEffect(() => {
    const el = bar.current;
    if (!anchor || !el) { setPos(undefined); return; }
    const w = vp.container.clientWidth, h = vp.container.clientHeight;
    const bw = el.offsetWidth, bh = el.offsetHeight;
    const left = Math.min(Math.max(anchor.x - bw / 2, MARGIN + 48), w - bw - MARGIN);
    let top = anchor.top - GAP - bh;
    if (top < 60) top = anchor.bottom + GAP <= h - bh - 90 ? anchor.bottom + GAP : 60;
    setPos({ left: Math.round(left), top: Math.round(top) });
  }, [anchor, sum?.title, stage, vp]);

  if (!ids.length || !sum) return null;
  const tools = STAGE_TOOLS[stage] ?? [];
  const partIds = new Set(ids.map((id) => build.instances[id].partId));
  const repairable = issues.some((i) => i.fixCommandId === 'parts.repair' && i.partId && partIds.has(i.partId));
  const allLocked = ids.every((id) => build.instances[id].locked);
  const problems = issues.filter((i) => i.partId && partIds.has(i.partId) && i.severity !== 'info').length;

  return (
    <div ref={bar} className="vp-parttools" role="toolbar" aria-label={`Tools for ${sum.title}`}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}>
      <Tooltip>
        <TooltipTrigger asChild><span className="vp-parttools-name" tabIndex={0}>{sum.title}</span></TooltipTrigger>
        <TooltipContent side="top">{[sum.size, ...sum.facts, sum.units].filter(Boolean).join(' · ')}</TooltipContent>
      </Tooltip>
      {tools.map((t) => {
        const info = TOOL_INFO[t];
        const label = t === 'repair' && problems ? `${info.label}: ${problems} ${problems === 1 ? 'problem' : 'problems'}` : info.label;
        return (
          <Btn key={t} label={label} keys={info.keys} on={tool === t} onClick={() => (tool === t ? closeTool() : openTool(t))}>
            {info.icon === 'inspect' ? <Icon name="inspect" size={16} /> : <info.icon />}
            {t === 'repair' && problems > 0 && <i className="vp-parttools-dot" aria-hidden="true" />}
          </Btn>
        );
      })}
      {repairable && <Btn label="Repair" onClick={() => void run('parts.repair', { partIds: [...partIds] })}><Wrench /></Btn>}
      <span className="vp-sep" aria-hidden="true" />
      <Btn label="Duplicate" keys="Mod+D" onClick={() => void run('instances.duplicate')}><Copy /></Btn>
      {stage === 'place' && <Btn label={allLocked ? 'Unlock' : 'Lock in place'} keys="L" on={allLocked} onClick={() => void run('instances.setLocked', { ids, locked: !allLocked })}>{allLocked ? <Lock /> : <LockOpen />}</Btn>}
      <Btn label="Remove" keys="Delete" onClick={() => void run('instances.delete')}><Trash2 /></Btn>
    </div>
  );
}

function Btn({ label, keys, on, onClick, children }: { label: string; keys?: string; on?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label={label} aria-pressed={on} aria-keyshortcuts={keys} onClick={onClick}
          className="relative text-vp-ink hover:bg-vp-line hover:text-white aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary aria-pressed:hover:text-primary-foreground">{children}</Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}{keys && <Kbd>{formatShortcut(keys)}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}
