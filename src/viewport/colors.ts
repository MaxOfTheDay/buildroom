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
 * Colours that depend on the viewport background (Settings: Match theme, Dark or Light). Part shades are a
 * step darker on the light background so their outlines and shading keep contrast; selection is deeper.
 * The CSS side is the --vp-* tokens per data-theme in src/ui/tokens.css.
 */
export type VpScheme = 'dark' | 'light';
export interface SceneColors { bg: string; plate: string; gridMinor: string; gridMajor: string; edges: string; front: string; parts: readonly string[]; selected: string }
export const VP_SCENE: Record<VpScheme, SceneColors> = {
  dark: { bg: VP.bg, plate: '#1a1e25', gridMinor: '#242a33', gridMajor: '#2e3440', edges: '#5a6475', front: VP.front, parts: VP.parts, selected: VP.selected },
  light: { bg: '#e3e6eb', plate: '#d7dbe1', gridMinor: '#c9ced6', gridMajor: '#b3bac5', edges: '#6d7787', front: '#4a5361',
    parts: ['#959daa', '#a8afba', '#868e9c', '#b5bbc4', '#7c8492'], selected: '#3a66f0' },
};
