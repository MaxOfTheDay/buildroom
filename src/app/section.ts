import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { SectionAxis, SectionSpec } from '../viewport/section';
import type { Build } from '../core/model/types';
import { fmtArea } from '../core/units';

/** Section view state: view only, never part of the build or its history. */
export interface SectionState extends SectionSpec { open: boolean }

const plane = (on: boolean) => ({ on, pos: 0, flip: false });
export const sectionStore = createStore<SectionState>()(() => ({ open: false, mode: 'cut', thickness: 2, axes: { x: plane(false), y: plane(false), z: plane(true) } }));
export const useSection = <T,>(pick: (s: SectionState) => T) => useStore(sectionStore, pick);

/**
 * Turn the section on or off. On opens with the planes through the middle of the parts (`centre`), so the
 * first view cuts the build in half horizontally: the cut people want most often.
 */
export function toggleSection(centre?: [number, number, number]) {
  const s = sectionStore.getState();
  if (s.open) { sectionStore.setState({ open: false }); return; }
  const axes = { ...s.axes };
  if (centre) (['x', 'y', 'z'] as const).forEach((a, k) => { axes[a] = { ...axes[a], pos: Math.round(centre[k] * 10) / 10 }; });
  if (!(['x', 'y', 'z'] as const).some((a) => axes[a].on)) axes.z = { ...axes.z, on: true };
  sectionStore.setState({ open: true, axes });
}
/** Change one plane. A slice is one band, so in slice mode turning an axis on turns the others off. */
export const setPlane = (a: SectionAxis, p: Partial<SectionSpec['axes'][SectionAxis]>) =>
  sectionStore.setState((s) => {
    const axes = { ...s.axes, [a]: { ...s.axes[a], ...p } };
    if (s.mode === 'slice' && p.on) for (const o of AXES) if (o !== a) axes[o] = { ...axes[o], on: false };
    return { axes };
  });

/** Cut away (every plane cuts: a section box), corner (only where all planes' sides meet) or slice (one band: keeps the first active axis, Z first). */
export function setSectionMode(mode: SectionSpec['mode']) {
  sectionStore.setState((s) => {
    if (mode !== 'slice') return { mode };
    const keep = (['z', 'y', 'x'] as const).find((a) => s.axes[a].on) ?? 'z';
    const axes = { ...s.axes };
    for (const o of AXES) axes[o] = { ...axes[o], on: o === keep };
    return { mode, axes };
  });
}
const AXES: SectionAxis[] = ['x', 'y', 'z'];

/** Slab of Layer view (mm): thin enough that only the faces on its two planes show from above. */
export const LAYER_SLAB = 0.2;

/**
 * Layer view: one build layer as a slicer shows it, the filled cut faces of every part at height z seen from above.
 * Slice mode on Z alone with a thin slab; the Z cut keeps its height when it is on, else z (the parts' middle). The
 * camera turn to Top is the caller's (actions.ts), so this stays a store change. ↑/↓ on the Z tag step through layers.
 */
export function layerView(z: number) {
  const s = sectionStore.getState();
  const pos = s.open && s.axes.z.on ? s.axes.z.pos : Math.round(z * 10) / 10;
  sectionStore.setState({
    open: true, mode: 'slice', thickness: LAYER_SLAB,
    axes: { x: { ...s.axes.x, on: false }, y: { ...s.axes.y, on: false }, z: { ...s.axes.z, on: true, pos, flip: false } },
  });
}
/** Whether the section is in Layer view now. */
export const isLayerView = (s: SectionState) => s.open && s.mode === 'slice' && s.axes.z.on && !s.axes.x.on && !s.axes.y.on && s.thickness <= LAYER_SLAB;

/**
 * A height pointed at outside the section view (the cross-section graph's hovered layer), drawn as a faint
 * Z outline in the build volume. View only: it never clips.
 */
export const probeStore = createStore<{ z?: number }>()(() => ({}));
export const useProbe = () => useStore(probeStore, (s) => s.z);
export const setProbe = (z: number | undefined) => { if (probeStore.getState().z !== z) probeStore.setState({ z }); };

/**
 * Cut the view at height z: opens the section with only Z on (cut away above, the mode kept unless it is
 * Slice), or, when it is already open, moves the Z plane there and turns it on.
 */
export function sectionAtHeight(z: number) {
  const pos = Math.round(z * 10) / 10;
  const s = sectionStore.getState();
  if (s.open) { setPlane('z', { on: true, pos }); return; }
  const axes = { x: { ...s.axes.x, on: false }, y: { ...s.axes.y, on: false }, z: { ...s.axes.z, on: true, pos, flip: false } };
  sectionStore.setState({ open: true, mode: s.mode === 'slice' ? 'cut' : s.mode, axes });
}

/**
 * What a Z cut at height z crosses, from the layer profile the Build detail graph draws (the same 1 mm layer, so the
 * tag and the graph read the same number): the layer's area (% of the plate when the plate is known) and the parts
 * with material in that layer. Undefined above or below the parts, or while the profile is for an older build.
 */
export function cutReadout(cs: { step: number; areas: ArrayLike<number>; groups?: Record<string, ArrayLike<number>>; build: Readonly<Build> } | undefined,
  build: Readonly<Build>, plate: number, z: number): { area: string; parts: string[] } | undefined {
  if (!cs || cs.build !== build || !cs.areas.length) return undefined;
  const k = Math.floor(z / cs.step);
  if (k < 0 || k >= cs.areas.length || cs.areas[k] <= 1e-3) return undefined;
  const a = cs.areas[k];
  const area = plate > 0 ? `${((100 * a) / plate).toFixed(1)} % of plate` : fmtArea(a, 0);
  const parts = Object.entries(cs.groups ?? {}).filter(([, g]) => g[k] > 1e-3).map(([id]) => build.parts[id]?.name).filter((n): n is string => !!n).sort();
  return { area, parts };
}
