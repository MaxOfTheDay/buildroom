/**
 * parts.acceptIssue: the user says a warning is part of the design ("those arms are meant to be thin"). The part keeps
 * the kind in `accepted`; its issue is then listed as accepted (severity info) and counts nowhere: not in the rail,
 * the stage header, the Issues bar or the release check. Undoable, saved with the build; `accepted: false` reopens it.
 */
import type { Command, Id } from '../../model/types';
import { edit } from '../../model/build';
import { registerCommand } from '../registry';
import { whatParts } from '../../model/diff';
import { ACCEPTABLE } from '../../issues/mesh-issues';

const NAMES: Record<string, string> = { 'thin-wall': 'thin walls' };

export interface AcceptParams { partIds: Id[]; kind: string; accepted: boolean }

export const acceptIssue: Command<AcceptParams> = registerCommand<AcceptParams>({
  id: 'parts.acceptIssue',
  palette: 'hidden',
  label: 'Accept',
  describe: ({ partIds, kind, accepted }, before) => `${accepted ? 'Accept' : 'Reopen'} ${NAMES[kind] ?? kind} of ${whatParts(before, partIds)}`,
  stages: ['inspect', 'place', 'export'],
  isAvailable: (ctx) => Object.keys(ctx.build.parts).length > 0,
  async apply(ctx, { partIds, kind, accepted }) {
    if (!ACCEPTABLE.has(kind)) throw new Error('Only design warnings can be accepted');
    return edit(ctx.build, (d) => {
      for (const id of partIds) {
        const p = d.parts[id];
        if (!p) continue;
        const now = new Set(p.accepted ?? []);
        if (accepted) now.add(kind); else now.delete(kind);
        if (now.size) p.accepted = [...now]; else delete p.accepted;
      }
    });
  },
});
