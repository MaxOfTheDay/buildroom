import { useSyncExternalStore } from 'react';

/** Colour theme. Dark is the default; the choice is kept in localStorage. index.html applies it before first paint. */
export type Theme = 'dark' | 'light';
export const THEME_KEY = 'buildroom-theme';

const listeners = new Set<() => void>();

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(theme: Theme) {
  // Switch instantly: suspend transitions for one frame so controls don't fade between themes.
  const root = document.documentElement;
  root.classList.add('theme-switching');
  root.dataset.theme = theme;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode: theme still applies for this session */ }
  listeners.forEach((l) => l());
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getTheme, () => 'dark' as Theme);
  return [theme, setTheme];
}
