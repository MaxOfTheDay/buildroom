/**
 * What a fix button will change, in words and copies, before it is pressed (docs/design-system.md, "Fix buttons"):
 * the label names the target ("Repair Bauble", "Repair 2 parts"), `lines` say what each part gets (the hover card),
 * `instanceIds` are the copies the 3D view and the parts list light while the button is pointed at. Pure: built from
 * the issues the fix answers, so it costs no geometry.
 */
import type { Build, Id, Issue } from '../model/types';
import { count, partLabel } from '../model/diff';
import { copiesOf } from '../model/scope';

export interface FixLine { partId: Id; name: string; copies: number; what: string }
export interface FixTarget {
  commandId: string;
  /** The button's words: verb + target. */
  label: string;
  partIds: Id[];
  /** Every copy the fix changes. */
  instanceIds: Id[];
  /** One line per part: name, copies, what it gets. */
  lines: FixLine[];
}

/** What Repair does about each kind, for the hover card ("close open edges (8 edges · 1 hole)"). */
const REPAIR_WHAT: Record<string, string> = {
  'open-edges': 'close open edges',
  'flipped-normals': 'turn inside-out faces',
  degenerate: 'remove empty triangles',
};

const uniq = <T>(xs: T[]) => [...new Set(xs)];

/** Issues Repair can fix, optionally only error-level ones (the build's next step leaves harmless warnings alone). */
export const repairIssues = (issues: readonly Issue[], errorsOnly = false) =>
  issues.filter((i) => i.fixCommandId === 'parts.repair' && !!i.partId && (!errorsOnly || i.severity === 'error'));

/** "Repair Bauble" for one part, "Repair 3 parts" for several, from the issues it fixes. */
export function repairTarget(build: Readonly<Build>, issues: readonly Issue[]): FixTarget | undefined {
  const own = repairIssues(issues).filter((i) => build.parts[i.partId!]);
  const partIds = uniq(own.map((i) => i.partId!));
  if (!partIds.length) return undefined;
  const lines = partIds.map((pid) => {
    const mine = own.filter((i) => i.partId === pid);
    const what = uniq(mine.map((i) => `${REPAIR_WHAT[i.kind] ?? i.title.toLowerCase()}${i.detail ? ` (${i.detail})` : ''}`)).join(', ');
    return { partId: pid, name: partLabel(build.parts[pid].name), copies: copiesOf(build, pid).length, what };
  });
  return {
    commandId: 'parts.repair',
    label: partIds.length === 1 ? `Repair ${lines[0].name}` : `Repair ${count(partIds.length, 'part')}`,
    partIds,
    instanceIds: partIds.flatMap((p) => copiesOf(build, p)),
    lines,
  };
}

/** A part's own file units choice: always one part. */
export function unitsTarget(build: Readonly<Build>, partId: Id, detail?: string): FixTarget | undefined {
  const part = build.parts[partId];
  if (!part) return undefined;
  const name = partLabel(part.name);
  return { commandId: 'parts.setUnits', label: `Set units of "${name}"`, partIds: [partId], instanceIds: copiesOf(build, partId),
    lines: [{ partId, name, copies: copiesOf(build, partId).length, what: `choose its file units${detail ? ` (${detail})` : ''}` }] };
}
