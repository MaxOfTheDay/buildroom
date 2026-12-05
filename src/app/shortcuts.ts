import { redo, undo, run, select, scene } from '../core/model/store';
import type { Viewport } from '../viewport/viewport';
import { cancelPreview } from '../core/commands/preview';
import type { Interaction } from '../viewport/interaction';
import { isEditStage } from '../core/stages/stages';
import { openTool, closeTool, drawerStore, setEditMode, startRename } from './drawer';
import { saveBuild } from './project';

export type ShortcutHandler = (e: KeyboardEvent) => boolean;
const handlers: ShortcutHandler[] = [];
export const addShortcut = (h: ShortcutHandler) => { handlers.push(h); return () => { handlers.splice(handlers.indexOf(h), 1); }; };

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable
  || !!t.closest('[role=listbox], [role=menu], [role=dialog]')); // open Radix popups own their keys (typeahead)

/** Global keyboard shortcuts (CLAUDE.md §8). Ignored while typing in a field. */
export function installShortcuts() {
  const onKey = (e: KeyboardEvent) => {
    if (typing(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); void saveBuild(); return; } // save the build (app/project.ts)
    for (const h of handlers) if (h(e)) { e.preventDefault(); return; }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

/** Viewport shortcuts (CLAUDE.md §8): W/E gizmo mode, R Scale part tab, 0/7/1/3 views, F frame, Del delete, Mod+D duplicate, Esc clear, Mod+A all, L lock. */
export function installViewportShortcuts(vp: Viewport, inter: Interaction) {
  return addShortcut((e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const editing = isEditStage(scene.getState().stage);
    if (mod && k === 'd') { if (editing) void run('instances.duplicate'); return true; }
    if (mod && k === 'a') { select(Object.keys(scene.getState().build.instances)); return true; }
    if (mod || e.altKey) return false;
    if (e.key === 'F2') {
      const s = scene.getState(), parts = new Set(s.selection.map((id) => s.build.instances[id]?.partId).filter(Boolean));
      if (parts.size !== 1) return false;
      startRename([...parts][0] as string);
      return true;
    }
    if (k === 'v') { setEditMode('select'); return true; }
    if (k === 'w') { setEditMode('translate'); return true; }
    if (k === 'e') { setEditMode('rotate'); return true; }
    if (k === 'c' && editing && scene.getState().selection.length) { openTool('cut'); return true; }
    if (k === 't' && scene.getState().stage === 'place' && scene.getState().selection.length) { openTool('label'); return true; }
    if (k === 'r' && editing && scene.getState().selection.length) { openTool('scale'); return true; } // Scale part
    if (k === 'l' && editing && scene.getState().selection.length) { void run('instances.setLocked'); return true; }
    if (k === 'f') { vp.frameBox(inter.selectionBox()); return true; }
    // standard views, numpad style: 0 iso, 7 top, 1 front, 3 right (the selection, or the whole volume)
    const view = ({ '0': 'iso', '7': 'top', '1': 'front', '3': 'right' } as const)[e.key as '0' | '7' | '1' | '3'];
    if (view) { vp.view(view, scene.getState().selection.length ? inter.selectionBox() : undefined); return true; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (editing) void run('instances.delete'); return true; }
    if (e.key === 'Escape') { if (scene.getState().preview) cancelPreview(); else if (drawerStore.getState().tool) closeTool(); else select([]); return true; }
    return false;
  });
}
