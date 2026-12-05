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
  error: '#f08a5d',
  warning: '#e0b65a',
  ok: '#9aa3b2',
  /** Triangles of the focused issue. */
  problem: '#ff2d55',
  /** Geometry a preview adds or changes (repair). */
  added: '#34d399',
  label: '#ffd166',
  /** The machine's front edge on the plate. */
  front: '#8a95a8',
  axisX: '#e5534b',
  axisY: '#57ab5a',
  axisZ: '#539bf5',
  /** Faces cut open by the section view: pale sand, so a cut wall reads as solid material, not as a state. */
  cap: '#e6d3ad',
} as const;
