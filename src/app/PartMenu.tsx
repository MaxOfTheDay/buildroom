import { useEffect, useRef, useState } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { scene, select } from '../core/model/store';
import { formatShortcut } from './palette-format';
import { MENU_ACTIONS, actionContext, actionIcon, actionState, getAction, labelOf, runAction } from './actions';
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

  return <ActionMenu at={at} onClose={() => setAt(undefined)} />;
}

/**
 * The actions for the selection as a menu at a point: on a part in the viewport (absolute, in the viewport box)
 * or on a row of the parts list (fixed, in the window). One list of items, so both menus stay the same.
 */
export function ActionMenu({ at, onClose, fixed }: { at?: { x: number; y: number }; onClose(): void; fixed?: boolean }) {
  const items = at ? menuItems() : [];
  return (
    <DropdownMenu open={!!at} onOpenChange={(o) => { if (!o) onClose(); }} modal={false}>
      {/* A 1×1 anchor at the pointer: the menu opens where you clicked. */}
      <DropdownMenuTrigger asChild><span className="menu-anchor" style={{ position: fixed ? 'fixed' : 'absolute', left: at?.x ?? 0, top: at?.y ?? 0 }} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right" sideOffset={4} className="w-56" aria-label="Actions for the selection"
        onContextMenu={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
        {items.map((it) => (
          <DropdownMenuItem key={it.label} onSelect={() => { onClose(); it.run(); }}>
            {it.icon}{it.label}{it.keys && <DropdownMenuShortcut>{formatShortcut(it.keys)}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The right-click menu's items: the registry's menu actions that apply to the selection now. */
function menuItems(): Item[] {
  const c = actionContext();
  return MENU_ACTIONS.map(getAction).filter((a) => actionState(a.id, c).ok)
    .map((a) => ({ label: labelOf(a, c), keys: a.keys, icon: actionIcon(a, c), run: () => runAction(a.id, c) }));
}
