/**
 * The build's next step: one suggestion, derived only from the build's state, for the stage header's
 * primary button (first-run review, proposal 3). Pure and technology-agnostic: it reads release checks,
 * issues and their `fixCommandId`, and the technology module's stage list; it names commands by id and
 * leaves labels for verbs to the UI's action registry where one exists.
 */
import type { Build, Issue, StageId } from '../model/types';
import type { ReleaseStatus } from '../stages/release';
import { placementTarget, type FixTarget } from '../issues/fix-target';

export type NextStep =
  | { kind: 'none' }
  | { kind: 'wait'; label: string }
  | { kind: 'stage'; stage: StageId; label: string }
  /** The build volume is unknown: open Machine details (a setting, not a stage). */
  | { kind: 'machine'; label: string }
  | { kind: 'command'; commandId: string; label: string; partIds: string[]; target?: FixTarget }
  | { kind: 'issue'; issueId: string; label: string };

export interface NextStepInput {
  build: Readonly<Build>;
  stage: StageId;
  /** The technology module's stages, in workflow order (the rail). */
  stages: StageId[];
  issues: Issue[];
  release: ReleaseStatus;
  /** Label of a stage, from the stage definitions. */
  stageLabel(stage: StageId): string;
  /** The technology's auto-place command, if it has one, and whether it ran on this build since the last import. */
  autoPlace?: { commandId: string; label: string; done: boolean };
  /** Part name for labels such as 'Set units of "Bell"'. */
  partName(partId: string): string;
}

const MESH_FIRST = ['open-edges', 'flipped-normals', 'degenerate', 'non-manifold', 'units', 'thin-wall'];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

export function nextStep(i: NextStepInput): NextStep {
  const { build, stage, stages, issues, release } = i;
  if (Object.keys(build.instances).length === 0) return { kind: 'none' };
  const at = (s: StageId) => stages.indexOf(s);
  const after = (s: StageId) => stages.slice(at(s) + 1).find((x) => x !== 'machine');
  const goStage = (s: StageId | undefined): NextStep => s ? { kind: 'stage', stage: s, label: i.stageLabel(s) } : { kind: 'none' };

  // 1. the volume must be known before anything can be checked against it
  if (release.checks.find((c) => c.id === 'machine')?.state === 'error') return { kind: 'machine', label: 'Set the build volume' };

  const placementFix = (): NextStep | undefined => {
    const t = placementTarget(build, issues.filter((x) => x.severity === 'error'));
    return t ? { kind: 'command', commandId: t.commandId, label: t.label, partIds: [], target: t } : undefined;
  };
  // 2. mesh errors repair can fix: one button for every repairable part, unless a placement fix unblocks more copies
  // (a smaller machine pushes most of the build outside: that is the bigger problem, journey review W8)
  const repairable = issues.filter((x) => x.severity === 'error' && x.fixCommandId === 'parts.repair');
  if (repairable.length) {
    const parts = uniq(repairable.map((x) => x.partId));
    const repairCopies = Object.values(build.instances).filter((c) => parts.includes(c.partId)).length;
    const p = placementFix();
    if (p?.kind === 'command' && (p.target?.instanceIds.length ?? 0) > repairCopies) return p;
    // the label names its target: one part by name, several by count (their names are on the button's hover card)
    return { kind: 'command', commandId: 'parts.repair', label: parts.length === 1 ? `Repair ${i.partName(parts[0])}` : `Repair ${plural(parts.length, 'part')}`, partIds: parts };
  }
  // 3. a part that looks like it was modelled in other units: the most likely mistake, fixed per part
  const units = issues.find((x) => x.kind === 'units' && x.fixCommandId && x.partId);
  if (units) return { kind: 'command', commandId: units.fixCommandId!, label: `Set units of "${i.partName(units.partId!)}"`, partIds: [units.partId!] };
  // 5 first in Place: the stage's own fixes go before a mesh error only the source can fix
  if (stage === 'place') { const p = placementFix(); if (p) return p; }
  // 4. errors only the source can fix: show the first one
  const meshError = issues.filter((x) => x.severity === 'error' && MESH_FIRST.includes(x.kind)).sort((a, b) => MESH_FIRST.indexOf(a.kind) - MESH_FIRST.indexOf(b.kind))[0];
  if (meshError) return { kind: 'issue', issueId: meshError.id, label: 'Show issue' };
  // 5. placement errors with a fix (overlap, out of volume, keep-out): move only the copies they name
  const placement = placementFix();
  if (placement) return placement;
  const other = issues.find((x) => x.severity === 'error');
  if (other) return { kind: 'issue', issueId: other.id, label: 'Show issue' };

  // 6. no errors: the checks may still be running
  if (release.running) return { kind: 'wait', label: 'Checking…' };

  // 7. walk the workflow from where the user is
  const placeAt = at('place');
  if (placeAt >= 0 && at(stage) < placeAt) return goStage('place');
  if (stage === 'place') {
    const copies = Object.keys(build.instances).length;
    if (i.autoPlace && !i.autoPlace.done && copies > 1) return { kind: 'command', commandId: i.autoPlace.commandId, label: i.autoPlace.label, partIds: [] };
    return goStage(after('place'));
  }
  if (release.ready && stage !== 'export' && stages.includes('export')) return { kind: 'stage', stage: 'export', label: 'Export' };
  if (stage === 'export') return { kind: 'none' };
  return goStage(after(stage));
}

/** Commands that add copies or replace parts: after one of these, the build has not been auto-placed yet. */
const GROWS = new Set(['parts.import', 'build.open', 'build.new', 'parts.setQuantity', 'instances.duplicate', 'parts.cut']);
/** Whether the auto-place command ran (and is not undone) since copies were last added. */
export function autoPlaceDone(history: { commandId: string; undone: boolean }[], commandId: string): boolean {
  let done = false;
  for (const e of history) { if (e.undone) break; if (e.commandId === commandId) done = true; else if (GROWS.has(e.commandId)) done = false; }
  return done;
}
