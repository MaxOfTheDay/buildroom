import { scene, useScene } from '../core/model/store';
import { applyPreview, cancelPreview } from '../core/commands/preview';
import { closeTool, drawerStore, type Tool } from './drawer';

/** The command each part tool previews and applies. */
export const TOOL_COMMAND: Record<Tool, string> = { scale: 'parts.scale', cut: 'parts.cut', label: 'instances.label' };

/** The open tool's preview, when one is on screen (or loading). */
export function toolPreview() {
  const tool = drawerStore.getState().tool;
  const p = scene.getState().preview;
  return tool && p?.commandId === TOOL_COMMAND[tool] ? p : undefined;
}
export const useToolPreview = (tool: Tool) => useScene((s) => (s.preview?.commandId === TOOL_COMMAND[tool] ? s.preview : undefined));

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
