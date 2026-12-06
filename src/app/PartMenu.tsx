import { useEffect, useState } from 'react';
import { selectionScope, shapeReach } from '../core/model/scope';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { scene, select } from '../core/model/store';
import { formatShortcut } from './palette-format';
import { IS_MAC } from '../ui/shortcut';
import { MENU_COPY_ACTIONS, MENU_PART_ACTIONS, actionContext, actionIcon, actionState, getAction, labelOf, runAction } from './actions';
import type { Viewport } from '../viewport/viewport';
import type { Interaction } from '../viewport/interaction';
import { setMenuFace } from './lay-flat';

type Item = { label: string; keys?: string; icon: React.ReactNode; run(): void };

/**
 * Right-click on a part (without dragging: right-drag still pans) opens the actions for it where you are
 * looking. Every item also exists in the panel or the palette.
 */
export function PartMenu({ vp, inter }: { vp: Viewport; inter: Interaction }) {
  const [at, setAt] = useState<{ x: number; y: number }>();
  useEffect(() => {
    const box = vp.container;
    // The browser menu never shows over the viewport. Ours opens on a right-click without drag (Interaction
    // follows the press), so a right-drag stays a pan. Listen on the whole viewport, not the canvas: on Windows
    // the contextmenu event comes after pointerup, when our menu's anchor already sits under the pointer.
    const openAt = (x: number, y: number) => {
      const hit = inter.pick(x, y);
      if (!hit) { setAt(undefined); setMenuFace(undefined); return; }
      if (!scene.getState().selection.includes(hit)) select([hit]);
      setMenuFace(inter.pickFace(x, y));
      const r = vp.container.getBoundingClientRect();
      setAt({ x: x - r.left, y: y - r.top });
    };
    // The other ways to ask for a context menu arrive only as a contextmenu event (button 0): Ctrl+click on a Mac
    // (at the pointer), and the Menu key or Shift+F10 while the canvas has focus (at the selection, if any).
    const atSelection = () => {
      if (!scene.getState().selection.length) return;
      const c = inter.selectionBox().getCenter(vp.camera.position.clone()).project(vp.camera);
      if (c.z > 1) return; // behind the camera
      const r = vp.container.getBoundingClientRect();
      setAt({ x: (c.x + 1) / 2 * r.width, y: (1 - c.y) / 2 * r.height });
    };
    const onContext = (e: MouseEvent) => {
      e.preventDefault();
      if (e.button !== 0) return; // a right-click: onContextClick has it
      if (IS_MAC && e.ctrlKey) openAt(e.clientX, e.clientY);
      else if (!e.clientX && !e.clientY) atSelection(); // a keyboard menu request the keydown below did not catch
    };
    // the Menu key and Shift+F10 on the focused canvas: at the selection (handled on keydown, so it works everywhere)
    const onKey = (e: KeyboardEvent) => {
      if (!isMenuKey(e)) return;
      e.preventDefault();
      atSelection();
    };
    const canvas = vp.renderer.domElement;
    canvas.addEventListener('keydown', onKey);
    const off = inter.onContextClick(openAt);
    box.addEventListener('contextmenu', onContext, true);
    return () => { off(); box.removeEventListener('contextmenu', onContext, true); canvas.removeEventListener('keydown', onKey); };
  }, [vp, inter]);

  return <ActionMenu at={at} onClose={() => { setAt(undefined); setMenuFace(undefined); }} />;
}

/** The keyboard's way to ask for a context menu: the Menu key or Shift+F10. */
export const isMenuKey = (e: { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }) =>
  !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'));

/**
 * The actions for the selection as a menu at a point: on a part in the viewport (absolute, in the viewport box)
 * or on a row of the parts list (fixed, in the window). One list of items, so both menus stay the same.
 */
export function ActionMenu({ at, onClose, fixed, lead }: { at?: { x: number; y: number }; onClose(): void; fixed?: boolean;
  /** Items of the row the menu opened on, above the selection's actions (an issue row's fix). */
  lead?: { label: string; icon?: React.ReactNode; run(): void }[] }) {
  const items = at ? menuItems() : { copy: [], part: [], heading: '' };
  const item = (it: Item) => (
    <DropdownMenuItem key={it.label} onSelect={() => { onClose(); it.run(); }}>
      {it.icon}{it.label}{it.keys && <DropdownMenuShortcut>{formatShortcut(it.keys)}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu open={!!at} onOpenChange={(o) => { if (!o) onClose(); }} modal={false}>
      {/* A 1×1 anchor at the pointer: the menu opens where you clicked. */}
      <DropdownMenuTrigger asChild><span className="menu-anchor" style={{ position: fixed ? 'fixed' : 'absolute', left: at?.x ?? 0, top: at?.y ?? 0 }} /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right" sideOffset={4} className="w-56" aria-label="Actions for the selection"
        onContextMenu={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
        {lead && lead.length > 0 && <>{lead.map((it) => item({ ...it, icon: it.icon ?? null }))}<DropdownMenuSeparator /></>}
        {items.copy.map(item)}
        {items.part.length > 0 && <>
          {items.copy.length > 0 && <DropdownMenuSeparator />}
          {/* the shape: these change every copy of the part, and the heading says how many */}
          <DropdownMenuLabel className="truncate">{items.heading}</DropdownMenuLabel>
          {items.part.map(item)}
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The right-click menu's items: the registry's menu actions that apply to the selection now, copy actions then part actions. */
function menuItems(): { copy: Item[]; part: Item[]; heading: string } {
  const c = actionContext();
  const pick = (ids: string[]) => ids.map(getAction).filter((a) => actionState(a.id, c).ok)
    .map((a) => ({ label: labelOf(a, c), keys: a.keys, icon: actionIcon(a, c), run: () => runAction(a.id, c) }));
  const sc = selectionScope(c.build, c.ids);
  const reach = shapeReach(c.build, c.partIds);
  const heading = sc.kind === 'part' ? `${sc.name}${reach ? ` · ${reach}` : ''}` : `${c.partIds.length} parts${reach ? ` · ${reach}` : ''}`;
  return { copy: pick(MENU_COPY_ACTIONS), part: pick(MENU_PART_ACTIONS), heading };
}
