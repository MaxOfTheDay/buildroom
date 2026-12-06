/**
 * The label font: an own 16-segment single-stroke font (A–Z, 0–9, - _ / + =). No three or manifold here, so the
 * main thread can measure and show label text exactly as it will be engraved.
 */
// ---------------------------------------------------------------- segment font (cell 0.6 × 1)
const P = { TL: [0, 1], TM: [0.3, 1], TR: [0.6, 1], ML: [0, 0.5], MM: [0.3, 0.5], MR: [0.6, 0.5], BL: [0, 0], BM: [0.3, 0], BR: [0.6, 0] } as const;
type Pt = keyof typeof P;
const S: Record<string, [Pt, Pt]> = {
  T1: ['TL', 'TM'], T2: ['TM', 'TR'], R1: ['TR', 'MR'], R2: ['MR', 'BR'], B1: ['BL', 'BM'], B2: ['BM', 'BR'], L1: ['TL', 'ML'], L2: ['ML', 'BL'],
  M1: ['ML', 'MM'], M2: ['MM', 'MR'], U: ['TM', 'MM'], D: ['MM', 'BM'], DUL: ['TL', 'MM'], DUR: ['TR', 'MM'], DLL: ['MM', 'BL'], DLR: ['MM', 'BR'], VL: ['ML', 'BM'], VR: ['MR', 'BM'],
};
const O = 'T1 T2 R1 R2 B1 B2 L1 L2';
const GLYPHS: Record<string, string> = {
  0: `${O} DLL DUR`, 1: 'R1 R2', 2: 'T1 T2 R1 M1 M2 L2 B1 B2', 3: 'T1 T2 R1 R2 B1 B2 M2', 4: 'L1 M1 M2 R1 R2', 5: 'T1 T2 L1 M1 M2 R2 B1 B2',
  6: 'T1 T2 L1 L2 B1 B2 R2 M1 M2', 7: 'T1 T2 R1 R2', 8: `${O} M1 M2`, 9: 'T1 T2 L1 R1 R2 M1 M2 B1 B2',
  A: 'T1 T2 L1 L2 R1 R2 M1 M2', B: 'T1 T2 R1 R2 B1 B2 U D M2', C: 'T1 T2 L1 L2 B1 B2', D: 'T1 T2 R1 R2 B1 B2 U D', E: 'T1 T2 L1 L2 B1 B2 M1',
  F: 'T1 T2 L1 L2 M1', G: 'T1 T2 L1 L2 B1 B2 R2 M2', H: 'L1 L2 R1 R2 M1 M2', I: 'T1 T2 U D B1 B2', J: 'R1 R2 B1 B2 L2', K: 'L1 L2 M1 DUR DLR',
  L: 'L1 L2 B1 B2', M: 'L1 L2 R1 R2 DUL DUR', N: 'L1 L2 R1 R2 DUL DLR', O, P: 'T1 T2 L1 L2 R1 M1 M2', Q: `${O} DLR`, R: 'T1 T2 L1 L2 R1 M1 M2 DLR',
  S: 'T1 T2 L1 M1 M2 R2 B1 B2', T: 'T1 T2 U D', U: 'L1 L2 R1 R2 B1 B2', V: 'L1 R1 VL VR', W: 'L1 L2 R1 R2 DLL DLR', X: 'DUL DUR DLL DLR',
  Y: 'DUL DUR D', Z: 'T1 T2 DUR DLL B1 B2', '-': 'M1 M2', _: 'B1 B2', '/': 'DUR DLL', '+': 'M1 M2 U D', '=': 'M1 M2 B1 B2',
};
/** Characters the label font can draw (others become spaces). */
export const LABEL_CHARS = Object.keys(GLYPHS).join('');
export const ADVANCE = 0.85; // per character, × height

/** Stroke segments of `text` in label units (height = 1), centred on the origin. */
export function textStrokes(text: string): [number, number, number, number][] {
  const chars = [...text.toUpperCase()];
  const width = chars.length ? chars.length * ADVANCE - (ADVANCE - 0.6) : 0;
  const out: [number, number, number, number][] = [];
  chars.forEach((ch, k) => {
    const g = GLYPHS[ch];
    if (!g) return;
    for (const s of g.split(' ')) {
      const [a, b] = S[s];
      const x0 = k * ADVANCE - width / 2;
      out.push([x0 + P[a][0], P[a][1] - 0.5, x0 + P[b][0], P[b][1] - 0.5]);
    }
  });
  return out;
}
export const textWidth = (text: string, height: number) => Math.max(0, [...text].length * ADVANCE - (ADVANCE - 0.6)) * height;

/** The text as the font engraves it: upper case, and `·` for each character the font can't draw (left as a gap). */
export const engravedText = (text: string) => [...text.toUpperCase()].map((c) => (c === ' ' || GLYPHS[c] ? c : '·')).join('');
/** Characters of `text` the font can't draw (upper-cased, each once). */
export const missingChars = (text: string) => [...new Set([...text.toUpperCase()].filter((c) => c !== ' ' && !GLYPHS[c]))];

/** Text direction (u) and up (v) for a face normal: on top/bottom faces text runs along X, on side faces it stays horizontal. */
export function labelFrame(n: readonly number[]): { u: [number, number, number]; v: [number, number, number] } {
  if (Math.abs(n[2]) > 0.9) return { u: [n[2] > 0 ? 1 : -1, 0, 0], v: [0, 1, 0] };
  const u = [-n[1], n[0], 0];
  const l = Math.hypot(u[0], u[1]);
  return { u: [u[0] / l, u[1] / l, 0], v: [0, 0, 1] };
}

/**
 * The label as lines in part space, for the viewport's ghost under the pointer: each stroke's centre line and the
 * outline of the space it takes (text width × height), lifted `lift` mm off the surface at `point` along `normal`.
 */
export function labelGhost(text: string, height: number, point: readonly number[], normal: readonly number[], lift = 0.05): Float32Array {
  const { u, v } = labelFrame(normal);
  const w = textWidth(text, height) / 2, h = height / 2;
  const at = (x: number, y: number) => [0, 1, 2].map((k) => point[k] + u[k] * x + v[k] * y + normal[k] * lift);
  const out: number[] = [];
  for (const [x0, y0, x1, y1] of textStrokes(text)) out.push(...at(x0 * height, y0 * height), ...at(x1 * height, y1 * height));
  const pad = height * 0.25;
  const c = [[-w - pad, -h - pad], [w + pad, -h - pad], [w + pad, h + pad], [-w - pad, h + pad]];
  for (let i = 0; i < 4; i++) out.push(...at(c[i][0], c[i][1]), ...at(c[(i + 1) % 4][0], c[(i + 1) % 4][1]));
  return new Float32Array(out);
}

/** Points (in the label's u/v units, mm) where the surface should be under a label of this size: corners, centre, along long edges. */
export function labelProbes(text: string, height: number): [number, number][] {
  const w = textWidth(text, height) / 2, h = height / 2;
  const out: [number, number][] = [[0, 0]];
  const steps = Math.max(1, Math.ceil((2 * w) / Math.max(height, 1)));
  for (let i = 0; i <= steps; i++) { const x = -w + (2 * w * i) / steps; out.push([x, -h], [x, h]); }
  return out;
}
