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
  /** The verb alone, for a row that already names its part ("Repair", "Nest apart", "Drop to plate"). */
  verb: string;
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
    verb: 'Repair',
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
  return { commandId: 'parts.setUnits', label: `Set units of "${name}"`, verb: 'Set file units', partIds: [partId], instanceIds: copiesOf(build, partId),
    lines: [{ partId, name, copies: copiesOf(build, partId).length, what: `choose its file units${detail ? ` (${detail})` : ''}` }] };
}

const PLACEMENT_FIXES = new Set(['instances.dropToFloor', 'build.autoNest']);
/** Issues a placement fix answers: copies below the plate (drop) or outside, overlapping, too close (nest). */
export const placementIssues = (issues: readonly Issue[]) => issues.filter((i) => !!i.instanceId && PLACEMENT_FIXES.has(i.fixCommandId ?? ''));

/**
 * The placement fix for some issues, moving only the copies they name (an overlap's other copy too) and never the
 * rest of the build: "Drop Star topper to plate" when every copy only sits below the plate, else a nest of just
 * those copies ("Nest 2 copies apart" for overlaps, "Nest 2 copies inside" for copies outside, "Fix 4 copies" for a
 * mix). Locked copies are left out; none left, no fix.
 */
export function placementTarget(build: Readonly<Build>, issues: readonly Issue[]): FixTarget | undefined {
  const own = placementIssues(issues).filter((i) => build.instances[i.instanceId!]);
  if (!own.length) return undefined;
  const free = (id: Id) => !!build.instances[id] && !build.instances[id].locked;
  const drop = own.every((i) => i.fixCommandId === 'instances.dropToFloor');
  const ids = uniq(own.flatMap((i) => [i.instanceId!, ...(drop ? [] : i.others ?? [])])).filter(free);
  if (!ids.length) return undefined;
  // what each copy gets, by part: dropped, moved clear of another copy, or nested back inside
  const what = (id: Id) => {
    const mine = own.filter((i) => i.instanceId === id || i.others?.includes(id));
    if (drop) return 'drop to the plate';
    const clear = mine.filter((i) => i.kind === 'collision' || i.kind === 'spacing');
    if (clear.length) {
      const other = clear[0].instanceId === id ? clear[0].others?.[0] : clear[0].instanceId;
      const name = other && build.parts[build.instances[other]?.partId] ? partLabel(build.parts[build.instances[other].partId].name) : 'another copy';
      return `move clear of ${name}`;
    }
    return 'nest back inside the volume';
  };
  const byPart = new Map<Id, Id[]>();
  for (const id of ids) { const p = build.instances[id].partId; byPart.set(p, [...(byPart.get(p) ?? []), id]); }
  const lines = [...byPart].map(([partId, copies]) => ({ partId, name: partLabel(build.parts[partId]?.name ?? 'Part'), copies: copies.length, what: uniq(copies.map(what)).join(', ') }));
  const n = ids.length;
  const one = n === 1 ? lines[0].name : undefined;
  const kinds = new Set(own.map((i) => i.kind));
  const apart = [...kinds].every((k) => k === 'collision' || k === 'spacing');
  const inside = [...kinds].every((k) => k === 'out-of-volume' || k === 'keep-out');
  const label = drop ? `Drop ${one ?? count(n, 'copy', 'copies')} to plate`
    : apart ? `Nest ${count(n, 'copy', 'copies')} apart`
    : inside ? `Nest ${one ?? count(n, 'copy', 'copies')} inside`
    : `Fix ${count(n, 'copy', 'copies')}`;
  const verb = drop ? 'Drop to plate' : apart ? 'Nest apart' : inside ? 'Nest inside' : 'Fix';
  return { commandId: drop ? 'instances.dropCopies' : 'build.autoNest', label, verb, partIds: [...byPart.keys()], instanceIds: ids, lines };
}
