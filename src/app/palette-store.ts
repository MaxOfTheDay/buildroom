import { createStore } from 'zustand';

/** The command palette's open state: `keys` lists only what has a keyboard shortcut (opened with ?). */
export const paletteStore = createStore<{ open: boolean; keys: boolean }>()(() => ({ open: false, keys: false }));
/** Opens the palette; `'keys'` opens it on the keyboard shortcuts. Any other argument (a click event) opens it whole. */
export const openPalette = (mode?: unknown) => paletteStore.setState({ open: true, keys: mode === 'keys' });
export const setPaletteOpen = (open: boolean) => paletteStore.setState(open ? { open } : { open, keys: false });
