/**
 * Frees meshes nothing can show again (CLAUDE.md §5: old meshes stay until their history entry
 * is dropped). Every scale, cut or repair preview makes new meshes in the worker and on the main
 * thread; without this they would pile up for the whole session.
 * Live = used by the build, mentioned in any history patch (undo/redo can bring it back), or pinned.
 * Never runs while a command or a preview is active: their meshes are not in the build yet.
 */
import type { Id } from './types';
import { scene, commandsRunning, historyPatches } from './store';
import { previewActive } from '../commands/preview';
import { meshes, releaseMesh } from '../../geometry/client';

export function liveMeshIds(): Set<Id> {
  const live = new Set<Id>();
  for (const p of Object.values(scene.getState().build.parts)) live.add(p.meshId);
  const walk = (v: unknown) => {
    if (typeof v === 'string') { if (meshes.info(v)) live.add(v); return; }
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return;
    for (const x of Object.values(v)) walk(x);
  };
  walk(historyPatches());
  return live;
}

/** Release every unused mesh now. Returns how many were released (0 when busy). */
export function collectMeshes(): number {
  if (commandsRunning() || previewActive()) return 0;
  const live = liveMeshIds();
  let n = 0;
  for (const id of meshes.ids()) if (!live.has(id) && !meshes.isPinned(id)) { releaseMesh(id); n++; }
  return n;
}

/** Collect a moment after the build, the history or the preview changes. */
export function startMeshGc(delayMs = 1000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { if (collectMeshes() === 0 && (commandsRunning() || previewActive())) schedule(); }, delayMs); };
  let prev: unknown, prevPreview: unknown;
  const unsub = scene.subscribe((s) => {
    if (s.historyLabels === prev && s.preview === prevPreview) return;
    prev = s.historyLabels; prevPreview = s.preview;
    schedule();
  });
  const unMesh = meshes.onChange(schedule); // late results of cancelled work
  return () => { unsub(); unMesh(); clearTimeout(timer); };
}
