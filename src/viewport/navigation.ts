/**
 * Mouse navigation presets: which button (and modifier) orbits, pans and zooms, so people coming from
 * another CAD tool keep their habits. The wheel zooms in every preset; the left button selects in the
 * CAD presets (drag = selection box). Pure, so it is unit-tested without a canvas.
 */
import type { MOUSE } from 'three';
import type { Navigation } from '../core/settings';

export type NavAction = 'orbit' | 'pan' | 'zoom' | 'none';
type Mods = { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean };
type Map3 = { left: NavAction; middle: NavAction; right: NavAction };

/** What each button does, per preset and modifier. Ctrl stands for Cmd on a Mac. */
export function navActions(preset: Navigation, e: Mods): Map3 {
  const shift = e.shiftKey, ctrl = e.ctrlKey || e.metaKey;
  switch (preset) {
    case 'solidworks': return { left: 'none', middle: ctrl ? 'pan' : shift ? 'zoom' : 'orbit', right: 'none' };
    case 'blender': return { left: 'none', middle: shift ? 'pan' : ctrl ? 'zoom' : 'orbit', right: 'none' };
    case 'fusion': return { left: 'none', middle: shift ? 'orbit' : 'pan', right: 'none' };
    default: return { left: ctrl ? 'pan' : 'orbit', middle: 'pan', right: 'pan' }; // Shift+left draws a selection box; middle pans as in PrusaSlicer, Cura and Fusion
  }
}

/** True when a plain left drag orbits; otherwise it draws a selection box. */
export const leftOrbits = (preset: Navigation) => preset === 'buildroom';

/** Short description for the Settings hint. */
export const NAV_HELP: Record<Navigation, { label: string; help: string }> = {
  buildroom: { label: 'Buildroom', help: 'Left drag orbits, right or middle drag pans, wheel zooms. Shift+drag selects with a box.' },
  solidworks: { label: 'SolidWorks', help: 'Middle drag orbits, Ctrl+middle pans, Shift+middle or wheel zooms. Left drag selects with a box.' },
  blender: { label: 'Blender', help: 'Middle drag orbits, Shift+middle pans, Ctrl+middle or wheel zooms. Left drag selects with a box.' },
  fusion: { label: 'Fusion', help: 'Middle drag pans, Shift+middle orbits, wheel zooms. Left drag selects with a box.' },
};

/** The status line's idle hint: how to select and move the view with this preset. */
export const NAV_STATUS: Record<Navigation, string> = {
  buildroom: 'Click to select · Shift+drag to box-select · drag to orbit · right-drag to pan',
  solidworks: 'Click to select · drag to box-select · middle-drag to orbit · Ctrl+middle to pan',
  blender: 'Click to select · drag to box-select · middle-drag to orbit · Shift+middle to pan',
  fusion: 'Click to select · drag to box-select · Shift+middle to orbit · middle-drag to pan',
};

/**
 * Values for OrbitControls.mouseButtons that give `navActions`. OrbitControls swaps rotate and pan
 * by itself while Ctrl, Cmd or Shift is held, so with a modifier down the opposite value is set.
 */
// THREE.MOUSE values, inlined so this file loads without the renderer build
const ROTATE = 0 as MOUSE, DOLLY = 1 as MOUSE, PAN = 2 as MOUSE;

export function orbitButtons(preset: Navigation, e: Mods): { LEFT: MOUSE | null; MIDDLE: MOUSE | null; RIGHT: MOUSE | null } {
  const swapped = e.shiftKey || e.ctrlKey || e.metaKey;
  const to = (a: NavAction): MOUSE | null =>
    a === 'zoom' ? DOLLY : a === 'orbit' ? (swapped ? PAN : ROTATE) : a === 'pan' ? (swapped ? ROTATE : PAN) : null;
  const m = navActions(preset, e);
  return { LEFT: to(m.left), MIDDLE: to(m.middle), RIGHT: to(m.right) };
}
