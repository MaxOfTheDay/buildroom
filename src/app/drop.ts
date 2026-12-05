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
    let depth = 0;
    const set = (dragging: boolean) => { if (dropStore.getState().dragging !== dragging) dropStore.setState({ dragging }); };
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; depth++; set(true); };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) set(false); };
    const over = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; };
    const start = () => { internal = true; };
    const end = () => { internal = false; depth = 0; set(false); };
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
    return () => { window.removeEventListener('dragstart', start); window.removeEventListener('dragend', end); window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);
}
