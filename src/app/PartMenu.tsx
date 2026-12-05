import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Copy, Lock, LockOpen, Scaling, Scan, Trash2, Wrench } from 'lucide-react';
import { Popover, PopoverAnchor, PopoverContent } from '../ui/components/popover';
import { Kbd } from '../ui/components/kbd';
import { run, scene, select } from '../core/model/store';
import { isEditStage } from '../core/stages/stages';
import { issuesStore } from '../core/issues/store';
import { formatShortcut } from './palette-format';
import { openTool } from './drawer';
import type { Viewport } from '../viewport/viewport';
import type { Interaction } from '../viewport/interaction';

type Item = { label: string; keys?: string; icon: React.ReactNode; run(): void };

/**
 * Right-click on a part (without dragging: right-drag still pans) opens the actions for it where you are
 * looking. Every item also exists in the panel or the palette.
 */
export function PartMenu({ vp, inter }: { vp: Viewport; inter: Interaction }) {
  const [at, setAt] = useState<{ x: number; y: number }>();
  const down = useRef<{ x: number; y: number } | undefined>(undefined);
  useEffect(() => {
    const el = vp.renderer.domElement;
    const box = vp.container;
    const onDown = (e: PointerEvent) => { if (e.button === 2) down.current = { x: e.clientX, y: e.clientY }; };
    // The browser menu never shows over the viewport. Ours opens on release, so a right-drag stays a pan.
    // Listen on the whole viewport, not the canvas: on Windows the contextmenu event comes after pointerup,
    // when our menu's anchor already sits under the pointer, so its target is not the canvas.
    const onContext = (e: MouseEvent) => e.preventDefault();
    const onUp = (e: PointerEvent) => {
      const d = down.current;
      down.current = undefined;
      if (e.button !== 2 || !d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
      const hit = inter.pick(e.clientX, e.clientY);
      if (!hit) { setAt(undefined); return; }
      if (!scene.getState().selection.includes(hit)) select([hit]);
      const r = vp.container.getBoundingClientRect();
      setAt({ x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('pointerdown', onDown);
    box.addEventListener('contextmenu', onContext, true);
    el.addEventListener('pointerup', onUp);
    return () => { el.removeEventListener('pointerdown', onDown); box.removeEventListener('contextmenu', onContext, true); el.removeEventListener('pointerup', onUp); };
  }, [vp, inter]);

  const close = () => setAt(undefined);
  const items = at ? menuItems(vp, inter) : [];
  return (
    <Popover open={!!at} onOpenChange={(o) => { if (!o) close(); }}>
      <PopoverAnchor asChild><span style={{ position: 'absolute', left: at?.x ?? 0, top: at?.y ?? 0, width: 1, height: 1, pointerEvents: 'none' }} /></PopoverAnchor>
      <PopoverContent align="start" side="right" sideOffset={4} className="w-56 p-1.5" onContextMenu={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
        <div className="menu" role="menu" aria-label="Actions for the selection"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
            const i = list.indexOf(document.activeElement as HTMLButtonElement);
            list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
          }}>
          {items.map((it) => (
            <button key={it.label} role="menuitem" onClick={() => { close(); it.run(); }}>
              {it.icon}{it.label}{it.keys && <Kbd className="ml-auto">{formatShortcut(it.keys)}</Kbd>}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function menuItems(vp: Viewport, inter: Interaction): Item[] {
  const s = scene.getState();
  const ids = s.selection.filter((id) => s.build.instances[id]);
  const frame: Item = { label: 'Frame', keys: 'F', icon: <Scan />, run: () => vp.frameBox(inter.selectionBox()) };
  if (!isEditStage(s.stage)) return [frame]; // review stages: look, don't edit
  const allLocked = ids.every((id) => s.build.instances[id].locked);
  const partIds = new Set(ids.map((id) => s.build.instances[id].partId));
  const repairable = issuesStore.getState().issues.some((i) => i.fixCommandId === 'parts.repair' && i.partId && partIds.has(i.partId));
  const out: Item[] = [
    frame,
    { label: 'Duplicate', keys: 'Mod+D', icon: <Copy />, run: () => void run('instances.duplicate') },
    { label: 'Drop to plate', icon: <ArrowDownToLine />, run: () => void run('instances.dropToFloor') },
    { label: allLocked ? 'Unlock' : 'Lock', keys: 'L', icon: allLocked ? <LockOpen /> : <Lock />, run: () => void run('instances.setLocked', { ids, locked: !allLocked }) },
    { label: 'Scale part…', keys: 'R', icon: <Scaling />, run: () => openTool('scale') },
  ];
  if (repairable) out.push({ label: 'Repair', icon: <Wrench />, run: () => void run('parts.repair', { partIds: [...partIds] }) });
  out.push({ label: 'Remove', keys: 'Delete', icon: <Trash2 />, run: () => void run('instances.delete') });
  return out;
}
