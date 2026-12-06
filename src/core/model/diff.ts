import type { Build, Id } from './types';
import { scopeObject, selectionScope } from './scope';

export interface BuildDiff { added: Id[]; removed: Id[]; changed: Id[]; partsChanged: Id[] }

/**
 * Which copies a change touched. Immer keeps unchanged objects identical, so this is a reference compare.
 * A copy counts as changed when its own record changed or its part did (new mesh after repair, scale, cut).
 */
export function diffBuilds(before: Readonly<Build>, after: Readonly<Build>): BuildDiff {
  const partsChanged = Object.keys(after.parts).filter((id) => before.parts[id] && before.parts[id] !== after.parts[id]);
  const pc = new Set(partsChanged);
  const added: Id[] = [], changed: Id[] = [];
  for (const [id, i] of Object.entries(after.instances)) {
    const b = before.instances[id];
    if (!b) added.push(id);
    else if (b !== i || pc.has(i.partId)) changed.push(id);
  }
  const removed = Object.keys(before.instances).filter((id) => !after.instances[id]);
  return { added, removed, changed, partsChanged };
}

/** A part name as people read it: file-name underscores become spaces. */
export const partLabel = (name: string) => name.replace(/_/g, ' ');

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** History and toasts name copies the way the card does: "copy 2 of Bauble", "Bauble (12 copies)", "5 copies" (src/core/model/scope.ts). */
export function whatCopies(build: Readonly<Build>, ids: Id[]): string {
  return scopeObject(selectionScope(build, ids));
}
/** "Bauble" for copies of one part, else "3 copies": for copies a command just made. */
export function newCopies(build: Readonly<Build>, ids: Id[]): string {
  const parts = new Set(ids.map((id) => build.instances[id]?.partId).filter(Boolean));
  if (parts.size === 1) { const n = build.parts[[...parts][0]!]?.name; if (n) return ids.length === 1 ? partLabel(n) : `${count(ids.length, 'copy', 'copies')} of ${partLabel(n)}`; }
  return count(ids.length, 'copy', 'copies');
}
export function whatParts(build: Readonly<Build>, ids: Id[]): string {
  const n = ids.length === 1 ? build.parts[ids[0]]?.name : undefined;
  return n ? partLabel(n) : count(ids.length, 'part');
}
