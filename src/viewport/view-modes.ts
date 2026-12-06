/**
 * How parts are drawn, as two independent choices: the draw style (geometry) and the colour source (what the colour
 * means). New view modes register a colour source here; the viewport and the menus read this list, so a mode
 * needs no paths of its own in the UI. Technology-agnostic: sources describe data, not processes.
 */
export type DrawStyle = 'solid' | 'wireframe' | 'xray';
export type ColourId = 'plain' | 'issues' | 'thickness' | 'height';

export interface DrawStyleDef { id: DrawStyle; label: string; hint: string; icon: 'shaded' | 'wireframe' | 'xray' }
export interface ColourSourceDef {
  id: ColourId;
  label: string;
  hint: string;
  /** CSS background for the menu swatch (and the menu button). */
  swatch: string;
  /** How the viewport realises it: instance tints, per-triangle heatmap meshes, or a shader ramp on world Z. */
  render: 'plain' | 'issues' | 'heatmap' | 'height';
}

export const DRAW_STYLES: DrawStyleDef[] = [
  { id: 'solid', label: 'Solid', hint: 'Shaded surfaces', icon: 'shaded' },
  { id: 'wireframe', label: 'Wireframe', hint: 'Triangle edges only', icon: 'wireframe' },
  { id: 'xray', label: 'X-ray', hint: 'See through parts: copies inside or behind others stay visible', icon: 'xray' },
];

export const HEIGHT_RAMP = ['#2b4a8a', '#6fb3c8', '#f0e08a'] as const;

export const COLOUR_SOURCES: ColourSourceDef[] = [
  { id: 'plain', label: 'Plain', hint: 'Neutral parts; colour only for selection and problems', swatch: '#9aa1ac', render: 'plain' },
  { id: 'issues', label: 'Issues', hint: 'Parts by status, affected areas highlighted', swatch: 'linear-gradient(135deg,#f0646d 50%,#e0b65a 50%)', render: 'issues' },
  { id: 'thickness', label: 'Wall thickness', hint: 'Thin walls in red, close to the minimum in amber, the rest plain', swatch: 'linear-gradient(90deg,#e5534b,#f0b94a,#a9b0bc)', render: 'heatmap' },
  { id: 'height', label: 'Height', hint: 'Colour by height in the build: where the tall parts are', swatch: `linear-gradient(90deg,${HEIGHT_RAMP.join(',')})`, render: 'height' },
];

export const drawStyle = (id: DrawStyle) => DRAW_STYLES.find((d) => d.id === id)!;
export const colourSource = (id: ColourId) => COLOUR_SOURCES.find((c) => c.id === id)!;
