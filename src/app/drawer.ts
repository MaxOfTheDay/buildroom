import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { scene } from '../core/model/store';
import { cancelPreview } from '../core/commands/preview';
import { isEditStage } from '../core/stages/stages';
import type { GizmoMode } from '../viewport/interaction';

export type Tool = 'scale' | 'cut' | 'label';
/**
 * The tool the part inspector shows for the selection (undefined = the part card),
 * and the edit mode (what a drag on the selection does). The part strip, shortcuts (R = Scale part),
 * the right-click menu and the palette set them; the viewport follows `mode`.
 */
export const drawerStore = createStore<{ tool?: Tool; nonce: number; mode: GizmoMode; unitsAsk: number }>()(() => ({ nonce: 0, mode: 'select', unitsAsk: 0 }));
/** Show the selected part's File units choice (issue fix, next step): the parts column opens and the choice takes focus. */
export const askFileUnits = () => drawerStore.setState((s) => ({ unitsAsk: s.unitsAsk + 1 }));
export const openTool = (tool: Tool) => drawerStore.setState((s) => ({ tool, nonce: s.nonce + 1 }));
export const closeTool = () => drawerStore.setState({ tool: undefined });
export const setEditMode = (mode: GizmoMode) => drawerStore.setState({ mode });
export const useDrawerRequest = () => useStore(drawerStore);

/** The command each part tool previews and applies. */
/** The commands each tool previews (Scale part also scales one copy on its own: instances.scale). */
export const TOOL_COMMAND: Record<Tool, readonly string[]> = { scale: ['parts.scale', 'instances.scale'], cut: ['parts.cut'], label: ['instances.label'] };
/** True when `commandId` is a preview of `tool`. */
export const isToolCommand = (tool: Tool | undefined, commandId: string | undefined) => !!tool && !!commandId && TOOL_COMMAND[tool].includes(commandId);

/**
 * A tool belongs to the selection, which lives under the parts list in every edit stage: moving between edit
 * stages keeps it open with its preview. It ends only when the selection goes away or a review stage (Export)
 * takes the part tools away, and then its preview goes with it: nothing of a closed tool stays on screen.
 */
let prev = scene.getState();
scene.subscribe((s) => {
  const tool = drawerStore.getState().tool;
  const ends = tool && ((s.stage !== prev.stage && !isEditStage(s.stage)) || (prev.selection.length && !s.selection.length));
  prev = s;
  if (!ends) return;
  if (isToolCommand(tool, s.preview?.commandId)) cancelPreview();
  closeTool();
});

/**
 * The one name being edited in place (EditableName): a part in its parts-list row ('list') or on the part card ('card'),
 * or the build's name in the top bar ('build'). Starting one edit ends any other.
 */
export const renameStore = createStore<{ partId?: string; where: 'list' | 'card' | 'build' }>()(() => ({ where: 'list' }));
/** Where it happens: the parts list when it is open, else the part card. */
export const startRename = (partId: string, where?: 'list' | 'card') =>
  renameStore.setState({ partId, where: where ?? (document.querySelector('.parts-col-list') ? 'list' : 'card') });
export const stopRename = () => renameStore.setState({ partId: undefined, where: 'list' });
export const startBuildRename = () => renameStore.setState({ partId: undefined, where: 'build' });
export const useRename = () => useStore(renameStore);
