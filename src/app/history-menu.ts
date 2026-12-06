import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

/** Whether the history list (the clock in the top bar) is open: its button, the palette and Mod+Alt+Z open it. */
const historyMenu = createStore<{ open: boolean }>(() => ({ open: false }));
export const useHistoryOpen = () => useStore(historyMenu, (s) => s.open);
export const setHistoryOpen = (open: boolean) => historyMenu.setState({ open });

/** Mod+Alt+Z opens the list (Blender's Undo History key in its older keymaps). */
export const HISTORY_KEYS = 'Mod+Alt+Z';
