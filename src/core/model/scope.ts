import type { Build, Id } from './types';
import { count, partLabel } from './diff';

/**
 * What a selection holds, in the words the app uses everywhere: a part is the shape, a copy is where one sits.
 * One part's copies give `part` (with how many of its copies are selected and, for one copy, which one);
 * copies of several parts give `parts`.
 */
export type SelectionScope =
  | { kind: 'none' }
  | { kind: 'part'; partId: Id; name: string; selected: number; total: number; index?: number }
  | { kind: 'parts'; selected: number; parts: number };

/** The copies of a part in a stable order (the order they were added), so "Copy 2" stays copy 2. */
export const copiesOf = (build: Readonly<Build>, partId: Id): Id[] => Object.values(build.instances).filter((i) => i.partId === partId).map((i) => i.id);

export function selectionScope(build: Readonly<Build>, ids: readonly Id[]): SelectionScope {
  const live = ids.filter((id) => build.instances[id]);
  if (!live.length) return { kind: 'none' };
  const parts = new Set(live.map((id) => build.instances[id].partId));
  if (parts.size > 1) return { kind: 'parts', selected: live.length, parts: parts.size };
  const partId = [...parts][0];
  const all = copiesOf(build, partId);
  const index = live.length === 1 ? all.indexOf(live[0]) + 1 : undefined;
  return { kind: 'part', partId, name: partLabel(build.parts[partId]?.name ?? 'Part'), selected: live.length, total: all.length, index };
}

/** True when the selection is some, not all, of one part's copies. */
export const isPartial = (s: SelectionScope) => s.kind === 'part' && s.selected < s.total;

/** The line under the part's name: "Copy 2 of 12", "3 of 12 copies", "All 12 copies"; empty for a part with one copy. */
export function scopeLine(s: SelectionScope): string {
  if (s.kind === 'none') return '';
  if (s.kind === 'parts') return `${count(s.selected, 'copy', 'copies')} of ${count(s.parts, 'part')}`;
  if (s.total <= 1) return '';
  if (s.selected === s.total) return `All ${s.total.toLocaleString()} copies`;
  if (s.selected === 1 && s.index) return `Copy ${s.index} of ${s.total.toLocaleString()}`;
  return `${s.selected.toLocaleString()} of ${count(s.total, 'copy', 'copies')}`;
}

/** Status line and history object: "Bauble", "copy 2 of Bauble", "3 copies of Bauble", "Bauble (12 copies)", "5 copies". */
export function scopeObject(s: SelectionScope): string {
  if (s.kind === 'none') return 'nothing';
  if (s.kind === 'parts') return count(s.selected, 'copy', 'copies');
  if (s.total <= 1) return s.name;
  if (s.selected === s.total) return `${s.name} (${count(s.total, 'copy', 'copies')})`;
  if (s.selected === 1 && s.index) return `copy ${s.index} of ${s.name}`;
  return `${count(s.selected, 'copy', 'copies')} of ${s.name}`;
}

/** What a shape tool (Scale part, Cut, Repair) changes: "" for a single copy, else "all 12 copies". */
export function shapeReach(build: Readonly<Build>, partIds: readonly Id[]): string {
  const n = partIds.reduce((a, p) => a + copiesOf(build, p).length, 0);
  return n > 1 ? (n === 2 ? 'both copies' : `all ${n.toLocaleString()} copies`) : '';
}
