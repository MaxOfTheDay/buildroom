/**
 * parts.setUnits: says what units a file without units was modelled in (mm, cm or inches). The part is rescaled
 * from the units it is read in now to the chosen ones, so choosing twice never compounds; copies stay where they are.
 * A fact about the file, not a size change: Scale part stays plain percentages. New mesh id; undo restores the old one.
 */
import type { Command, FileUnits, Id, Part } from '../../model/types';
import { edit } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { scaleMesh } from './scale';
import { whatParts } from '../../model/diff';
import { scaleLabels } from '../../model/label-follow';

/** Millimetres per file unit. */
export const MM: Record<FileUnits, number> = { mm: 1, cm: 10, in: 25.4 };
export const FILE_UNITS: FileUnits[] = ['mm', 'cm', 'in'];
export const FILE_UNIT_LABEL: Record<FileUnits, string> = { mm: 'mm', cm: 'cm', in: 'inch' };

/** The units a part is read in, for files without units; undefined when the file said. */
export const fileUnits = (p: Part): FileUnits | undefined => (p.unitsDetected === 'unknown' ? p.unitsRead ?? p.unitsAssumed ?? 'mm' : undefined);

export interface SetUnitsParams { partIds: Id[]; units: FileUnits }

export const setUnits: Command<SetUnitsParams> = registerCommand<SetUnitsParams>({
  id: 'parts.setUnits',
  palette: 'hidden',
  label: 'Set file units',
  announce: true,
  describe: ({ partIds, units }, before) => `${whatParts(before, partIds)} read as ${FILE_UNIT_LABEL[units]}`,
  stages: ['inspect', 'place'],
  // the next step asks for a part by id (nothing selected), the part card for the selected one
  isAvailable: (ctx) => Object.values(ctx.build.parts).some((p) => !!fileUnits(p)),
  async apply(ctx, { partIds, units }) {
    if (!FILE_UNITS.includes(units)) throw new Error('Units must be mm, cm or inch');
    const out: [Id, Id | undefined, Part['analysis'], number][] = [];
    for (const pid of partIds) {
      const part = ctx.build.parts[pid];
      const now = part && fileUnits(part);
      if (!part || !now || (now === units && part.unitsRead)) continue;
      const f = MM[units] / MM[now];
      if (f === 1) { out.push([pid, undefined, undefined, 1]); continue; }
      const r = await abortable(scaleMesh(part.meshId, [f, f, f]), ctx.signal);
      if (ctx.signal.aborted) return [];
      if (!r) throw new Error(`Could not rescale ${part.name}`);
      out.push([pid, r.meshId, r.analysis, f]);
    }
    if (!out.length) return [];
    return edit(ctx.build, (d) => {
      for (const [pid, meshId, analysis, f] of out) {
        d.parts[pid].unitsRead = units;
        if (meshId) { d.parts[pid].meshId = meshId; scaleLabels(d, pid, [f, f, f]); }
        if (analysis) d.parts[pid].analysis = analysis;
      }
    });
  },
});
