import { useEffect } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { addFiles } from './project';

/** True while files are dragged over the window: the parts list and the viewport show where they go. */
const dropStore = createStore<{ dragging: boolean }>()(() => ({ dragging: false }));
export const useFileDragging = () => useStore(dropStore, (s) => s.dragging);

/** A drag that started in the page (selected text, an image, a row) is never a file drop, even if it carries 'Files'. */
let internal = false;
const hasFiles = (e: DragEvent) => !internal && !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');

/**
 * Files dropped anywhere in the window are added as parts. Installed once, by the viewport host.
 * Only drags from outside the page that carry files count; enter/leave are counted because every child fires them.
 */
export function useWindowFileDrop() {
  useEffect(() => {
    let depth = 0, watchdog = 0;
    const set = (dragging: boolean) => { if (dropStore.getState().dragging !== dragging) dropStore.setState({ dragging }); };
    // Enter/leave counting misses a leave when the element under the pointer goes away (the drop hint itself,
    // a re-rendered row) or the drag is cancelled outside the window, which left "Drop files" up for good.
    // dragover repeats while a drag is over the page (at least every ~550 ms), so a quiet second means it is over.
    const alive = () => { clearTimeout(watchdog); watchdog = window.setTimeout(end, 1000); };
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; depth++; set(true); alive(); };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) set(false); };
    const over = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; set(true); alive(); };
    const start = () => { internal = true; };
    const end = () => { internal = false; depth = 0; clearTimeout(watchdog); set(false); };
    // No pointer events fire during a native drag, so a pointer move means any page drag is over, even one
    // whose dragend never arrived (its source was removed): file drops must not stay ignored.
    const moved = () => { internal = false; };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) { end(); return; }
      e.preventDefault();
      depth = 0; set(false);
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) void addFiles(files); // a project file opens, anything else is added as parts
    };
    window.addEventListener('dragstart', start);
    window.addEventListener('dragend', end);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('pointermove', moved, { passive: true });
    return () => { clearTimeout(watchdog); window.removeEventListener('pointermove', moved); window.removeEventListener('dragstart', start); window.removeEventListener('dragend', end); window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);
}
