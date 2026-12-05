import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

export type Tool = 'repair' | 'move' | 'scale' | 'cut' | 'label';
/** Which tab the selection drawer shows; shortcuts (R = Scale part) and the palette can switch it. */
export const drawerStore = createStore<{ tool?: Tool; nonce: number }>()(() => ({ nonce: 0 }));
export const openTool = (tool: Tool) => drawerStore.setState((s) => ({ tool, nonce: s.nonce + 1 }));
export const useDrawerRequest = () => useStore(drawerStore);
