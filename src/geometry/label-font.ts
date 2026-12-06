/**
 * The label font: Hershey Roman Simplex, a single-stroke font with every printable ASCII character (upper and lower
 * case, digits, signs), proportional widths (glyph data in label-glyphs.ts). Text height = capital height; descenders
 * (g, p, y) go below. No three or manifold here, so the main thread can measure and show label text exactly as it
 * will be engraved.
 */
import { HERSHEY_SIMPLEX } from './label-glyphs';

const UNIT = 21; // capitals run from y = −12 to 9 in the font's units
interface Glyph { advance: number; lines: [number, number][][] }
/** Glyphs in label units (capital height = 1, baseline at y = 0, x from the glyph's left edge). */
const GLYPHS: Record<string, Glyph> = {};
for (const [code, data] of Object.entries(HERSHEY_SIMPLEX)) {
  const v = (c: string) => c.charCodeAt(0) - 82;
  const left = v(data[0]), right = v(data[1]);
  const lines: [number, number][][] = [];
  let cur: [number, number][] = [];
  for (let i = 2; i + 1 < data.length; i += 2) {
    if (data[i] === ' ' && data[i + 1] === 'R') { if (cur.length) lines.push(cur); cur = []; continue; }
    cur.push([(v(data[i]) - left) / UNIT, (9 - v(data[i + 1])) / UNIT]);
  }
  if (cur.length) lines.push(cur);
  GLYPHS[String.fromCharCode(+code)] = { advance: (right - left) / UNIT, lines };
}

/** Characters the label font can draw (others leave a gap). */
export const LABEL_CHARS = Object.keys(GLYPHS).filter((c) => c !== ' ').join('');
const advance = (c: string) => GLYPHS[c]?.advance ?? GLYPHS[' '].advance;

/** Stroke segments of `text` in label units (capital height = 1), centred on the origin (capitals from −0.5 to 0.5). */
export function textStrokes(text: string): [number, number, number, number][] {
  const chars = [...text];
  let x = -chars.reduce((w, c) => w + advance(c), 0) / 2;
  const out: [number, number, number, number][] = [];
  for (const ch of chars) {
    for (const line of GLYPHS[ch]?.lines ?? []) {
      for (let k = 1; k < line.length; k++) out.push([x + line[k - 1][0], line[k - 1][1] - 0.5, x + line[k][0], line[k][1] - 0.5]);
    }
    x += advance(ch);
  }
  return out;
}
export const textWidth = (text: string, height: number) => [...text].reduce((w, c) => w + advance(c), 0) * height;

/** The text as the font engraves it: as typed, and `·` for each character the font can't draw (left as a gap). */
export const engravedText = (text: string) => [...text].map((c) => (GLYPHS[c] ? c : '·')).join('');
/** Characters of `text` the font can't draw (each once). */
export const missingChars = (text: string) => [...new Set([...text].filter((c) => !GLYPHS[c]))];

/** Width of a stroke for text of this height, mm: thick enough to sinter (≥ 0.5 mm). */
export const strokeWidth = (height: number) => Math.max(0.15 * height, 0.5);

/**
 * Will the label read once printed in powder? Starting points from common SLS/MJF design guides, not material data:
 * text at least 2 mm high, at least 0.3 mm deep (or raised), and engraved grooves no deeper than twice their width,
 * since loose powder stays in deep narrow grooves. Undefined when nothing stands out.
 */
export function readability(height: number, depth: number, raised = false): string | undefined {
  if (height < 2) return 'Text under 2 mm high may not read in powder.';
  if (depth < 0.3) return raised ? 'Raised under 0.3 mm may not read.' : 'Under 0.3 mm deep may fill with powder.';
  if (!raised && depth > 2 * strokeWidth(height)) return 'Deep, narrow grooves may keep powder in them.';
  return undefined;
}
