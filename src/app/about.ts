import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

declare const __BUILD_INFO__: { version: string; commit: string; date: string; built: string };

/** What this copy of the app was built from (vite.config.ts `define`). */
export const BUILD_INFO = typeof __BUILD_INFO__ === 'undefined' ? { version: 'dev', commit: '', date: '', built: '' } : __BUILD_INFO__;

/** Written next to index.html by the build (scripts/licences/vite-plugin.ts); not there under `npm run dev`. */
export const LICENCES_URL = './third-party-licences.html';

/** About Buildroom: open from the Settings menu or the palette (action `app.about`). */
export const aboutStore = createStore<{ open: boolean }>()(() => ({ open: false }));
export const setAboutOpen = (open: boolean) => aboutStore.setState({ open });
export const useAboutOpen = () => useStore(aboutStore, (s) => s.open);
