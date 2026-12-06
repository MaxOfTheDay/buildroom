import { layFlatStore, stopFacePick } from './lay-flat';
import { copiesOf, isPartial, selectionScope } from '../core/model/scope';
import { announce, select, scene } from '../core/model/store';
import { applyPreview, cancelPreview } from '../core/commands/preview';
import { drawerStore } from './drawer';
import { applyTool, cancelTool, historyStep, toolPreview } from './tool-preview';
import { actionContext, actionState, allActions, matchesKeys, runAction } from './actions';

export type ShortcutHandler = (e: KeyboardEvent) => boolean;
const handlers: ShortcutHandler[] = [];
export const addShortcut = (h: ShortcutHandler) => { handlers.push(h); return () => { handlers.splice(handlers.indexOf(h), 1); }; };

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable
  || !!t.closest('[role=listbox], [role=menu], [role=dialog]')); // open Radix popups own their keys (typeahead)

/** Keys that act even while typing in a field (Mod+S save, Mod+O open). */
const FIELD_SAFE = new Set(['s', 'o']);

/** Global keyboard shortcuts (CLAUDE.md §8). Ignored while typing in a field, except FIELD_SAFE. */
export function installShortcuts() {
  const onKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    // Esc that a popup already used to close itself (Radix prevents it) closes only that: it must not also step the
    // selection up or clear it (the right-click menu's Esc used to deselect the part it was opened on)
    if (e.key === 'Escape' && e.defaultPrevented) return;
    // in a field the keys are text editing, except the app's file keys (Save, Open), which a field never uses:
    // without this, Ctrl+S in the build name opened the browser's own Save dialog
    if (typing(e.target)) {
      if (!(mod && !e.altKey && FIELD_SAFE.has(e.key.toLowerCase()))) return;
      (e.target as HTMLElement).blur(); // commit the field first (a rename), then save or open
    }
    // while a preview is open, undo/redo step back out of it (historyStep), never through the history behind it
    if (mod && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); historyStep(e.shiftKey ? 'redo' : 'undo'); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); historyStep('redo'); return; }
    for (const h of handlers) if (h(e)) { e.preventDefault(); return; }
    // every key in the action registry (src/app/actions.ts): V/W/E, R/C/T, L, F2, F, 0/7/1/3, Del, Mod+D, Mod+O, Mod+S …
    const c = actionContext();
    const hit = allActions().filter((a) => a.keys && matchesKeys(a.keys, e));
    if (!hit.length) return;
    e.preventDefault(); // a known key that does not apply here still must not reach the browser (Mod+D bookmarks)
    // a held key repeats: undo and redo may (above), actions may not (holding Ctrl+D added a copy per repeat, L flickered)
    if (e.repeat) return;
    const a = hit.find((x) => actionState(x.id, c).ok);
    if (a) { runAction(a.id, c); return; }
    // a key that is offered but can't run now says why (Delete on a locked copy), instead of doing nothing
    const why = hit.map((x) => actionState(x.id, c)).find((st) => st.visible && st.reason);
    if (why?.reason) announce(why.reason[0].toUpperCase() + why.reason.slice(1), { tone: 'info' });
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

/** Esc on a selection steps up a level: some copies of a part → all its copies → nothing (Figma's Esc to the parent). */
function stepUp() {
  const { build, selection } = scene.getState();
  const sc = selectionScope(build, selection);
  if (isPartial(sc) && sc.kind === 'part') select(copiesOf(build, sc.partId)); else select([]);
}

/** Viewport keys with no button: Mod+A selects every copy, Esc cancels the tool (or a preview) or steps the selection up (copy → part → nothing), Enter applies the tool. */
export function installViewportShortcuts() {
  return addShortcut((e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'a') { select(Object.keys(scene.getState().build.instances)); return true; }
    // a tool owns its preview: Esc cancels both and goes back to the part; another preview (nest, repair) cancels alone
    if (e.key === 'Escape' && !mod && !e.altKey) { if (layFlatStore.getState().picking) stopFacePick(); else if (drawerStore.getState().tool) cancelTool(); else if (scene.getState().preview) cancelPreview(); else stepUp(); return true; }
    // Enter applies the open tool's preview (a focused button keeps its own Enter; fields never get here)
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey && toolPreview() && !toolPreview()?.loading && !(e.target instanceof HTMLElement && e.target.closest('button, [role="radio"]'))) { void applyTool(); return true; }
    // … and a preview without a tool (repair, auto-nest, arrange) from its bar
    const pv = scene.getState().preview;
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey && pv && !pv.loading && !toolPreview() && !(e.target instanceof HTMLElement && e.target.closest('button, [role="radio"]'))) { void applyPreview(); return true; }
    return false;
  });
}
