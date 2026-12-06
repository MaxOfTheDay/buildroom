/**
 * Pre-flight: what still blocks releasing the build (CLAUDE.md §6: Validate is green only when
 * no error issues remain). Technology-agnostic: it reads issues by kind group, not by process.
 */
import { fmtLengths } from '../units';
import type { Build, Issue, MachineProfile } from '../model/types';
import { effectiveVolume } from '../../machines';

/** pending: nothing to check yet (no parts) */
export type CheckState = 'ok' | 'error' | 'warning' | 'running' | 'pending';
/**
 * One row of Validate's Checks, written like an issue (docs/design-system.md, "Issue rows and copy"): a short
 * label, the measured fact as detail (empty while running: the icon and the status line say it), the why in hint.
 */
export interface ReleaseCheck { id: string; label: string; state: CheckState; detail: string; hint: string; issues: Issue[] }
export interface ReleaseStatus { ready: boolean; running: boolean; checks: ReleaseCheck[]; errors: number; warnings: number }

const MESH_KINDS = new Set(['open-edges', 'non-manifold', 'flipped-normals', 'degenerate', 'thin-wall', 'units', 'check-failed']);
/** A problem with the part's shape (every copy has it), as opposed to where one copy sits (placement). */
export const isShapeIssue = (i: Pick<Issue, 'kind'>) => MESH_KINDS.has(i.kind);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const BLOCKS = 'Errors block export; warnings don\u2019t.';
const HINT = {
  parts: 'The build needs at least one copy to export.',
  machine: 'Placement, checks and auto-nest use the build volume. Pick a machine with a known volume, or enter it in the Machine stage.',
  mesh: `Every part must be closed and consistently oriented, with walls at least the minimum thickness. ${BLOCKS}`,
  placement: `Every copy must sit inside the build volume, overlap no other and keep the minimum spacing. ${BLOCKS}`,
};

function group(id: 'mesh' | 'placement', label: string, issues: Issue[], running: boolean, okText: string): ReleaseCheck {
  const errors = issues.filter((i) => i.severity === 'error'), warnings = issues.filter((i) => i.severity === 'warning');
  // accepted warnings (parts.acceptIssue) are listed under the check, said once, and change nothing
  const accepted = issues.filter((i) => i.accepted);
  const state: CheckState = errors.length ? 'error' : running ? 'running' : warnings.length ? 'warning' : 'ok';
  const counts = [errors.length && plural(errors.length, 'error'), warnings.length && plural(warnings.length, 'warning')].filter(Boolean).join(' · ');
  const detail = [counts || (running ? '' : okText), accepted.length ? `${accepted.length} accepted` : ''].filter(Boolean).join(' · ');
  return { id, label, state, detail, hint: HINT[id], issues: [...errors, ...warnings, ...accepted] };
}

export function releaseStatus(build: Readonly<Build>, machine: MachineProfile, issues: Issue[], progress: { inspecting: boolean; measuring: boolean; checkingPlacement: boolean }): ReleaseStatus {
  const vol = effectiveVolume(machine, build.machineOverrides.buildVolume);
  const n = Object.keys(build.instances).length;
  const checks: ReleaseCheck[] = [
    { id: 'parts', label: 'Parts', state: n ? 'ok' : 'error', detail: n ? plural(n, 'copy', 'copies') : 'None yet', hint: HINT.parts, issues: [] },
    { id: 'machine', label: 'Build volume', state: vol.known ? 'ok' : 'error',
      detail: vol.known ? `${fmtLengths([vol.size.x, vol.size.y, vol.size.z])}${vol.userEntered ? ' · entered' : ''}` : 'Unknown', hint: HINT.machine, issues: [] },
    n ? group('mesh', 'Mesh quality', issues.filter((i) => MESH_KINDS.has(i.kind)), progress.inspecting || progress.measuring, plural(Object.keys(build.parts).length, 'part'))
      : { id: 'mesh', label: 'Mesh quality', state: 'pending', detail: '', hint: HINT.mesh, issues: [] },
    n ? group('placement', 'Placement', issues.filter((i) => !MESH_KINDS.has(i.kind)), progress.checkingPlacement, plural(n, 'copy', 'copies'))
      : { id: 'placement', label: 'Placement', state: 'pending', detail: '', hint: HINT.placement, issues: [] },
  ];
  // a failing check without issues of its own (no parts, unknown volume) counts as one error
  const errors = issues.filter((i) => i.severity === 'error').length + checks.filter((c) => c.state === 'error' && c.issues.length === 0).length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const running = checks.some((c) => c.state === 'running');
  return { ready: checks.every((c) => c.state === 'ok' || c.state === 'warning'), running, checks, errors, warnings };
}
