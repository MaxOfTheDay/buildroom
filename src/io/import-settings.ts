/**
 * Import settings that are not part of the build (main thread, remembered in localStorage):
 * CAD tessellation quality for now. Read by `parts.import`, changed in Settings.
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_IMPORT_OPTIONS, type CadQuality, type ImportOptions } from './formats';

const KEY = 'buildroom.cadQuality';
const listeners = new Set<() => void>();
const read = (): CadQuality => {
  try { const v = globalThis.localStorage?.getItem(KEY); return v === 'coarse' || v === 'fine' || v === 'normal' ? v : DEFAULT_IMPORT_OPTIONS.cadQuality; } catch { return DEFAULT_IMPORT_OPTIONS.cadQuality; }
};
let quality = read();

export const importOptions = (): ImportOptions => ({ cadQuality: quality });
export function setCadQuality(q: CadQuality) {
  quality = q;
  try { globalThis.localStorage?.setItem(KEY, q); } catch { /* private mode */ }
  for (const l of listeners) l();
}
export function useCadQuality(): CadQuality {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => quality);
}
