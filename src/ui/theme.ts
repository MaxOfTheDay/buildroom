import { useSyncExternalStore } from 'react';

/**
 * Colour theme: Dark (default), Light, or System (follows the OS and its changes). The choice is kept in
 * localStorage; index.html applies it before first paint. `data-theme` on <html> is always the effective theme.
 */
export type Theme = 'dark' | 'light';
export type ThemeChoice = Theme | 'system';
export const THEME_KEY = 'buildroom-theme';

const listeners = new Set<() => void>();
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : undefined;

function storedChoice(): ThemeChoice {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'system' ? v : 'dark'; } catch { return 'dark'; }
}
let choice: ThemeChoice = typeof document === 'undefined' ? 'dark' : storedChoice();

/** The theme a choice means right now. */
export const resolveTheme = (c: ThemeChoice, systemLight = !!media?.matches): Theme => (c === 'system' ? (systemLight ? 'light' : 'dark') : c);

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}
export const getThemeChoice = () => choice;

function apply() {
  const root = document.documentElement, next = resolveTheme(choice);
  if (root.dataset.theme !== next) {
    // Switch instantly: suspend transitions for one frame so controls don't fade between themes.
    root.classList.add('theme-switching');
    root.dataset.theme = next;
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  }
  listeners.forEach((l) => l());
}
media?.addEventListener('change', () => { if (choice === 'system') apply(); });

export function setTheme(c: ThemeChoice) {
  choice = c;
  try { localStorage.setItem(THEME_KEY, c); } catch { /* private mode: theme still applies for this session */ }
  apply();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The effective theme (dark or light) and the setter. */
export function useTheme(): [Theme, (t: ThemeChoice) => void] {
  return [useSyncExternalStore(subscribe, getTheme, () => 'dark' as Theme), setTheme];
}
/** What the person chose: dark, light or system. */
export function useThemeChoice(): [ThemeChoice, (t: ThemeChoice) => void] {
  return [useSyncExternalStore(subscribe, getThemeChoice, () => 'dark' as ThemeChoice), setTheme];
}
