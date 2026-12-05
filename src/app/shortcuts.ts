import { redo, undo } from '../core/model/store';

export type ShortcutHandler = (e: KeyboardEvent) => boolean;
const handlers: ShortcutHandler[] = [];
export const addShortcut = (h: ShortcutHandler) => { handlers.push(h); return () => { handlers.splice(handlers.indexOf(h), 1); }; };

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

/** Global keyboard shortcuts (CLAUDE.md §8). Ignored while typing in a field. */
export function installShortcuts() {
  const onKey = (e: KeyboardEvent) => {
    if (typing(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    for (const h of handlers) if (h(e)) { e.preventDefault(); return; }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
