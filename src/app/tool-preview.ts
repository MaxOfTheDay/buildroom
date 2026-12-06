import { scene, useScene, undo, redo } from '../core/model/store';
import { applyPreview, cancelPreview, previewDrops } from '../core/commands/preview';
import { useStore } from 'zustand';
import { closeTool, drawerStore, TOOL_COMMAND, isToolCommand, type Tool } from './drawer';

export { TOOL_COMMAND, isToolCommand };

/** The open tool's preview, when one is on screen (or loading). */
export function toolPreview() {
  const tool = drawerStore.getState().tool;
  const p = scene.getState().preview;
  return isToolCommand(tool, p?.commandId) ? p : undefined;
}
export const useToolPreview = (tool: Tool) => useScene((s) => (isToolCommand(tool, s.preview?.commandId) ? s.preview : undefined));

/**
 * Bumps each time this tool's preview was dropped because the build changed under it (a duplicate, a lock, a setting):
 * the tool's panel draws its preview again from its fields while the tool is still open (0 = never dropped).
 */
export function usePreviewDropped(tool: Tool): number {
  return useStore(previewDrops, (d) => (d.n && isToolCommand(tool, d.commandId) ? d.n : 0));
}
/** True while `tool` is the open tool and nothing previews: the moment to draw its preview again after a drop. */
export const shouldRedraw = (tool: Tool) => drawerStore.getState().tool === tool && !scene.getState().preview;

/** Apply: commit what the preview shows and go back to the part. */
export async function applyTool() {
  if (!toolPreview()) return;
  await applyPreview();
  closeTool();
}

/** Cancel: drop the preview and go back to the part (Esc). */
export function cancelTool() {
  if (toolPreview()) cancelPreview();
  closeTool();
}

/**
 * Undo / redo from the keys or the top bar: while a preview is open they step back out of it (as Cancel does) and
 * leave the history alone; undoing the step before an open preview changed the build under it.
 */
export function historyStep(dir: 'undo' | 'redo') {
  if (scene.getState().preview) { if (toolPreview()) cancelTool(); else cancelPreview(); return; }
  if (dir === 'undo') undo(); else redo();
}
