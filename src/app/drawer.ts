import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { scene } from '../core/model/store';

export type Tool = 'repair' | 'move' | 'scale' | 'cut' | 'label';
/**
 * The tool the context panel shows for the selection (undefined = the stage's own content).
 * The part toolbar, shortcuts (R = Scale part), the right-click menu and the palette open one.
 */
export const drawerStore = createStore<{ tool?: Tool; nonce: number }>()(() => ({ nonce: 0 }));
export const openTool = (tool: Tool) => drawerStore.setState((s) => ({ tool, nonce: s.nonce + 1 }));
export const closeTool = () => drawerStore.setState({ tool: undefined });
export const useDrawerRequest = () => useStore(drawerStore);

// a tool belongs to a selection and a stage: it closes when either goes away
let prev = scene.getState();
scene.subscribe((s) => {
  if (drawerStore.getState().tool && (s.stage !== prev.stage || (prev.selection.length && !s.selection.length))) closeTool();
  prev = s;
});
