/** Pure helpers for the command palette (kept apart from the component so tests need no viewport). */

export { formatShortcut } from '../ui/shortcut';

/** Ranks label matches above keyword matches; cmdk's default fuzzy match is too loose for 40 machine names. */
export function paletteFilter(value: string, search: string, keywords: string[] = []): number {
  const q = search.trim().toLowerCase();
  if (!q) return 1;
  const words = q.split(/\s+/);
  const hay = value.toLowerCase();
  const all = `${hay} ${keywords.join(' ').toLowerCase()}`;
  if (!words.every((w) => all.includes(w))) return 0;
  if (hay.startsWith(q)) return 1;
  return words.every((w) => hay.includes(w)) ? 0.8 : 0.5;
}
