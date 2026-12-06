/**
 * App settings: how this person likes to work, the same for every build (mouse navigation, units,
 * default machine, viewport quality and background; the theme lives in src/ui/theme.ts). Kept in localStorage on this device, never in the build or
 * the project file; per-build settings belong to the Build. Each value is validated on load and on
 * change, so a stale or hand-edited entry falls back to its default instead of breaking the app.
 */
import { z } from 'zod';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

export const NAVIGATION = ['buildroom', 'solidworks', 'blender', 'fusion'] as const;
export const LENGTH_UNITS = ['mm', 'in'] as const;
export const VIEWPORT_QUALITY = ['auto', 'high', 'battery'] as const;
export const VIEWPORT_BACKGROUND = ['theme', 'dark', 'light'] as const;
export const RESTING_COLOURS = ['issues', 'plain'] as const;

export type Navigation = (typeof NAVIGATION)[number];
export type LengthUnit = (typeof LENGTH_UNITS)[number];
export type ViewportQuality = (typeof VIEWPORT_QUALITY)[number];
export type ViewportBackground = (typeof VIEWPORT_BACKGROUND)[number];

const schema = z.object({
  /** Which mouse buttons orbit, pan and zoom. */
  navigation: z.enum(NAVIGATION),
  /** How to read files that carry no units (STL, OBJ, …). */
  unitlessFiles: z.enum(LENGTH_UNITS),
  /** Units lengths are shown and typed in. The model stays in millimetres (CLAUDE.md §1.5). */
  displayUnits: z.enum(LENGTH_UNITS),
  /** Machine a new build starts on; null = the built-in default. Checked against the profiles where it is used. */
  defaultMachineId: z.string().min(1).nullable(),
  /** Resolution and detail trade-off for the viewport. */
  viewportQuality: z.enum(VIEWPORT_QUALITY),
  /** Viewport background: follow the app theme, or always dark or light. */
  viewportBackground: z.enum(VIEWPORT_BACKGROUND),
  /** Resting Colour by: the last of Issues or Plain the person chose (data views such as Height are for a look and not kept). */
  colourBy: z.enum(RESTING_COLOURS),
});
export type AppSettings = z.infer<typeof schema>;

export const DEFAULT_SETTINGS: AppSettings = { navigation: 'buildroom', unitlessFiles: 'mm', displayUnits: 'mm', defaultMachineId: null, viewportQuality: 'auto', viewportBackground: 'theme', colourBy: 'issues' };
export const SETTINGS_KEY = 'buildroom.settings';

/** Every known field that validates is kept; anything else takes its default. */
export function parseSettings(raw: unknown): AppSettings {
  const out: AppSettings = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    const r = schema.shape[k].safeParse(src[k]);
    if (r.success) (out as Record<string, unknown>)[k] = r.data;
  }
  return out;
}

function load(): AppSettings {
  try { return parseSettings(JSON.parse(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? 'null')); } catch { return { ...DEFAULT_SETTINGS }; }
}

export const settings = createStore<AppSettings>()(load);
export const useSettings = <T>(sel: (s: AppSettings) => T): T => useStore(settings, sel);

/** Changes one setting. Invalid values are refused (throws), so callers find mistakes at once. */
export function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  const v = schema.shape[key].parse(value) as AppSettings[K];
  settings.setState({ [key]: v } as Pick<AppSettings, K>);
  try { globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings.getState())); } catch { /* private mode: applies for this session */ }
}

/** Tests: back to defaults (nothing persisted). */
export const resetSettings = () => settings.setState({ ...DEFAULT_SETTINGS }, true);
