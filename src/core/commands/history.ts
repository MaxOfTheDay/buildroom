import { applyPatches, produceWithPatches } from 'immer';
import type { Build, Id, Patch } from '../model/types';

export interface HistoryEntry {
  commandId: string; label: string; forward: Patch[]; inverse: Patch[];
  /** When the step was taken (ms), for the history list's time column; a merge moves it to the newest run. */
  at: number;
  /** Copies the step added or changed, in the build after it: the history list lights them when pointed at. */
  ids: Id[];
  /** For merging repeated runs (Command.mergeKey): the key, when it was pushed, and the build before it. */
  merge?: { key: string; at: number; before: Build };
  /** Key order of parts and instances before a step that removed some: undo puts them back where they were. */
  order?: KeyOrder;
}

export interface KeyOrder { parts: string[]; instances: string[] }

/** The key order to keep for a step whose inverse adds parts or copies back (a remove, a cut). */
export function orderToKeep(before: Build, inverse: Patch[]): KeyOrder | undefined {
  const readds = inverse.some((p) => p.op === 'add' && p.path.length === 2 && (p.path[0] === 'parts' || p.path[0] === 'instances'));
  return readds ? { parts: Object.keys(before.parts), instances: Object.keys(before.instances) } : undefined;
}

/** `rec` with its keys in `order` (keys it no longer has are skipped, new ones follow). Same object when nothing moves. */
function reorder<T>(rec: Record<string, T>, order: string[]): Record<string, T> {
  const keys = Object.keys(rec);
  const want = [...order.filter((k) => k in rec), ...keys.filter((k) => !order.includes(k))];
  if (want.every((k, i) => keys[i] === k)) return rec;
  const out: Record<string, T> = {};
  for (const k of want) out[k] = rec[k];
  return out;
}

/** Parts and copies back in the order they had (an object's key order is the list order). */
export function restoreOrder(build: Build, order: KeyOrder | undefined): Build {
  if (!order) return build;
  const parts = reorder(build.parts, order.parts), instances = reorder(build.instances, order.instances);
  return parts === build.parts && instances === build.instances ? build : { ...build, parts, instances };
}

/** Apply forward patches and derive the inverse from the same operation. */
export function applyWithInverse(build: Build, forward: Patch[]): { build: Build; inverse: Patch[] } {
  const [next, , inverse] = produceWithPatches(build, (d) => { applyPatches(d, forward); });
  return { build: next, inverse };
}

/**
 * What the state before the oldest kept entry is: an empty build, a build restored from this browser (a new session
 * keeps no history), or a state after steps the 200-step limit dropped. The history list names it.
 */
export interface HistoryBase { kind: 'empty' | 'restored'; at: number }

/** The history list's bottom row: the state before the oldest kept step. */
export function baseLabel(base: HistoryBase, trimmed: boolean): string {
  return trimmed ? 'Oldest kept state' : base.kind === 'restored' ? 'Restored from this browser' : 'Empty build';
}

/** Quick repeats with the same merge key, this close together, merge (Command.mergeWindowMs can widen it). */
export const MERGE_WINDOW_MS = 1000;

/** Linear undo/redo stack. `index` points past the last applied entry. */
export class History {
  entries: HistoryEntry[] = [];
  index = 0;
  limit = 200;
  base: HistoryBase = { kind: 'empty', at: Date.now() };
  /** Entries dropped off the front by `limit` since the base: the base row then names the oldest kept state. */
  dropped = 0;

  /** Start over from `base` (a new session). */
  reset(base: HistoryBase) { this.entries = []; this.index = 0; this.dropped = 0; this.base = base; }

  push(e: HistoryEntry) {
    this.entries.length = this.index; // drop the redo branch
    const prev = this.entries[this.index - 1];
    if (prev) delete prev.merge; // only the newest entry can take a merge; don't keep its old build alive
    this.entries.push(e);
    if (this.entries.length > this.limit) { this.entries.shift(); this.dropped++; }
    this.index = this.entries.length;
  }
  /** The newest applied entry, when it can still take a merge (nothing undone after it). */
  mergeable(key: string, now: number, windowMs = MERGE_WINDOW_MS): HistoryEntry | undefined {
    const top = this.entries[this.index - 1];
    if (this.index !== this.entries.length || !top?.merge || top.merge.key !== key || now - top.merge.at > windowMs) return undefined;
    return top;
  }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.entries.length; }
  undo(build: Build): Build | undefined {
    if (!this.canUndo) return undefined;
    const e = this.entries[--this.index];
    return restoreOrder(applyPatches(build, e.inverse), e.order);
  }
  redo(build: Build): Build | undefined {
    if (!this.canRedo) return undefined;
    return applyPatches(build, this.entries[this.index++].forward);
  }
}
