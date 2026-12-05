import { useSyncExternalStore } from 'react';

/** Colour theme. Dark is the default; the choice is kept in localStorage. index.html applies it before first paint. */
export type Theme = 'dark' | 'light';
export const THEME_KEY = 'buildroom-theme';

const listeners = new Set<() => void>();

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode: theme still applies for this session */ }
  listeners.forEach((l) => l());
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getTheme, () => 'dark' as Theme);
  return [theme, setTheme];
}
