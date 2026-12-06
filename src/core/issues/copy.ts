/**
 * Issue copy (docs/design-system.md, "Issues"): each kind's one-sentence why, shown in a hint, never per row.
 * Titles and details are written where the issue is made; this is the part that is the same for every issue
 * of a kind. Technology modules add their own kinds' hints next to their validators.
 */
export const ISSUE_HINTS = {
  'check-failed': 'A check that could not run is never a pass. It runs again after the next change, or reload.',
  'open-edges': 'The mesh is not closed, so it cannot be sliced reliably. Repair fills the holes.',
  'non-manifold': 'Edges shared by more than two faces. Fix this in the source CAD or export the file again.',
  'flipped-normals': 'Faces that point inward make inside and outside ambiguous. Repair turns them.',
  degenerate: 'Triangles with no area. Harmless for most slicers; Repair removes them.',
  'thin-wall': 'Walls thinner than the minimum wall may not build or may break. Thicken them in CAD, or lower the minimum if your material allows.',
  units: 'A part this small was probably modelled in inches or centimetres. Set its file units.',
  'label-wall': 'An engraving this deep leaves a wall under the label thinner than the minimum wall, so it may break through. Make the label shallower, or emboss it.',
  'keep-out': 'The machine keeps this zone free. Move the copy out of it.',
  collision: 'Overlapping copies fuse into one piece.',
  spacing: 'Copies closer than the minimum spacing may stick together.',
  'placement-check-failed': 'A check that could not run is never a pass. It runs again after the next change, or reload.',
} as const;

/** Kinds found on a part's mesh (one issue per part); the rest are about placed copies. */
export const PART_KINDS: ReadonlySet<string> = new Set(['check-failed', 'open-edges', 'non-manifold', 'flipped-normals', 'degenerate', 'thin-wall', 'units']);

/** One line for places with room for only one (tooltips, status line): "Open edges: 12 edges · 2 holes". */
export const issueText = (i: { title: string; detail?: string }) => (i.detail ? `${i.title}: ${i.detail}` : i.title);

/**
 * The copy rules an issue must meet (docs/design-system.md, "Issues"): a title of at most 3 words with no full stop,
 * a detail of at most 48 characters that states a fact (no sentence, no advice), the why in `hint`. Empty when fine.
 */
export function issueCopyProblems(i: { title: string; detail?: string; hint?: string }): string[] {
  const out: string[] = [];
  if (!i.title || i.title.split(/\s+/).length > 3) out.push(`title "${i.title}" is not 1–3 words`);
  if (/[.!?]$/.test(i.title)) out.push(`title "${i.title}" ends with punctuation`);
  if (i.title && i.title[0] !== i.title[0].toUpperCase()) out.push(`title "${i.title}" is not sentence case`);
  if (i.detail !== undefined && i.detail.length > 48) out.push(`detail "${i.detail}" is longer than 48 characters`);
  if (i.detail && /[.!?]\s|\.$/.test(i.detail)) out.push(`detail "${i.detail}" is a sentence`);
  if (i.hint !== undefined && !/[.]$/.test(i.hint)) out.push(`hint "${i.hint}" is not a full sentence`);
  return out;
}
