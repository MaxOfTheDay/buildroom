/**
 * Viewport colours. Colour in the viewport carries meaning only (state), parts are neutral greys that differ
 * slightly in lightness so neighbouring parts stay apart. The same values are the --vp-* tokens in
 * src/ui/tokens.css (legends read those); test/ui/vp-colors.test.ts keeps the two in step.
 */
export const VP = {
  bg: '#14171c',
  /** Neutral part shades, by part order. No hue: hue is for state. */
  parts: ['#a9b0bc', '#bec4cd', '#959dab', '#cdd1d8', '#8b93a0'],
  selected: '#7fa0ff',
  error: '#f0646d',
  warning: '#e0b65a',
  /**
   * Whole-copy tints in the Issues view: half way between the part grey and the status colour, so the copy reads
   * as "has a problem" while the full colour stays for where the problem is (affected triangles, out-of-volume hatch).
   */
  errorTint: '#cd8a95',
  warningTint: '#c5b38b',
  ok: '#9aa3b2',
  /** Triangles of the focused issue. */
  affected: '#ff1f3d',
  /** Geometry a preview adds or changes (repair). */
  added: '#34d399',
  /** Label text (engraved at export): dark neutral, so it reads as a recess, not as a warning. */
  label: '#3d434d',
  /** The machine's front edge on the plate. */
  front: '#8a95a8',
  axisX: '#e5534b',
  axisY: '#57ab5a',
  axisZ: '#539bf5',
  /**
   * Faces cut open by the section view: the part's own shade times these factors (fill, and the hatch lines),
   * so a cut reads as solid material of that part, not as a state. No hue.
   */
  capFill: 0.62,
  capInk: 0.9,
} as const;

/**
 * The scene's look per viewport background (Settings: Match theme, Dark or Light): backdrop, plate, grid, volume
 * lines, part shades, selection and lights. Everything the 3D view draws for "where" (not "what state") is here,
 * so restyling the scene is an edit to this table. The CSS side is the --vp-* tokens per data-theme in
 * src/ui/tokens.css (`bg` is the token the overlays read; the backdrop gradient runs from `bgTop` to `bg`).
 */
export type VpScheme = 'dark' | 'light';
export interface SceneColors {
  /** Backdrop: a vertical gradient behind the canvas (CSS, no draw call), `bgTop` at the top to `bg` at the bottom. */
  bg: string; bgTop: string;
  /** Plate fill, its 10 mm and 50 mm grid lines, and its outline (the strongest line of the plate). */
  plate: string; gridMinor: string; gridMajor: string; plateEdge: string;
  /** Build-volume walls and top: thinner in meaning than the plate, so drawn fainter (`volumeOpacity` of the way from
   * the backdrop to `edges`), `wallWidth` CSS pixels wide. */
  edges: string; volumeOpacity: number; wallWidth: number;
  /** Contact shade under parts resting on the plate: how much the plate darkens at full contact (0 = off). */
  contactShade: number;
  front: string; parts: readonly string[]; selected: string;
  /** Section view: the line where a cut crosses a part (ink, never a hue: blue is the selection). */
  cutLine: string;
  /** Lights (no shadows): sky/ground hemisphere along +Z, plus a key light that follows the camera. */
  sky: string; ground: string; hemi: number; key: number;
}
export const VP_SCENE: Record<VpScheme, SceneColors> = {
  dark: { bg: VP.bg, bgTop: '#1d222b', plate: '#1e232b', gridMinor: '#272d37', gridMajor: '#323844', plateEdge: '#5d6778', edges: '#6a7486', volumeOpacity: 0.5, wallWidth: 1, contactShade: 0.85,
    front: VP.front, parts: VP.parts, selected: VP.selected, cutLine: '#0b0e14', sky: '#ffffff', ground: '#3c424c', hemi: 1.1, key: 1.9 },
  light: { bg: '#e3e6eb', bgTop: '#f1f3f6', plate: '#d7dbe2', gridMinor: '#cbd0d8', gridMajor: '#b7bec8', plateEdge: '#77818f', edges: '#6d7787', volumeOpacity: 0.55, wallWidth: 1, contactShade: 0.42,
    front: '#4a5361', parts: ['#959daa', '#a8afba', '#868e9c', '#b5bbc4', '#7c8492'], selected: '#3a66f0', cutLine: '#1d222a', sky: '#ffffff', ground: '#5a606a', hemi: 1.2, key: 2 },
};

/**
 * How state reads on a part: selection and hover never change the part's shade (it carries the colour mode); they
 * are a thin outline around the copy (outline.ts). Selected = the selection blue, the active copy of several a
 * lighter blue, hover the same blue faded towards the background ("this is what a click selects").
 */
export const VP_STATE = {
  /** Active copy: selection blue this far towards white. Hover: this far towards the background. */
  activeLift: 0.45, hoverFade: 0.5,
  /** Other copies of the selected part (what a shape tool also changes): the selection blue this far towards the background, fainter than hover. */
  siblingFade: 0.72,
  /** Copies a preview leaves alone: their shade this far towards the background, so what the preview changes stands out. */
  previewDim: 0.6,
  /** Selection marks (selection-marks.ts): the part of a bracket hidden behind other geometry, the plate footprint. */
  occludedOpacity: 0.35, footprintOpacity: 0.55,
  /** Other copies of a multi-selection: their brackets this far from the selection colour towards the backdrop. */
  secondaryDim: 0.4,
} as const;
