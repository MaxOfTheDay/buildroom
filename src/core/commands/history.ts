import { applyPatches, produceWithPatches } from 'immer';
import type { Build, Patch } from '../model/types';

export interface HistoryEntry { commandId: string; label: string; forward: Patch[]; inverse: Patch[] }

/** Apply forward patches and derive the inverse from the same operation. */
export function applyWithInverse(build: Build, forward: Patch[]): { build: Build; inverse: Patch[] } {
  const [next, , inverse] = produceWithPatches(build, (d) => { applyPatches(d, forward); });
  return { build: next, inverse };
}

/** Linear undo/redo stack. `index` points past the last applied entry. */
export class History {
  entries: HistoryEntry[] = [];
  index = 0;
  limit = 200;

  push(e: HistoryEntry) {
    this.entries.length = this.index; // drop the redo branch
    this.entries.push(e);
    if (this.entries.length > this.limit) this.entries.shift();
    this.index = this.entries.length;
  }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.entries.length; }
  undo(build: Build): Build | undefined {
    if (!this.canUndo) return undefined;
    return applyPatches(build, this.entries[--this.index].inverse);
  }
  redo(build: Build): Build | undefined {
    if (!this.canRedo) return undefined;
    return applyPatches(build, this.entries[this.index++].forward);
  }
}
