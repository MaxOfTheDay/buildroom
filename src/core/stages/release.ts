/**
 * Pre-flight: what still blocks releasing the build (CLAUDE.md §6: Validate is green only when
 * no error issues remain). Technology-agnostic: it reads issues by kind group, not by process.
 */
import { fmtLengths } from '../units';
import type { Build, Issue, MachineProfile } from '../model/types';
import { effectiveVolume } from '../../machines';

/** pending: nothing to check yet (no parts) */
export type CheckState = 'ok' | 'error' | 'warning' | 'running' | 'pending';
export interface ReleaseCheck { id: string; label: string; state: CheckState; detail: string; issues: Issue[] }
export interface ReleaseStatus { ready: boolean; running: boolean; checks: ReleaseCheck[]; errors: number; warnings: number }

const MESH_KINDS = new Set(['open-edges', 'non-manifold', 'flipped-normals', 'degenerate', 'thin-wall', 'units', 'check-failed']);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function group(id: string, label: string, issues: Issue[], running: boolean, okText: string, runningText: string): ReleaseCheck {
  const errors = issues.filter((i) => i.severity === 'error'), warnings = issues.filter((i) => i.severity === 'warning');
  const state: CheckState = errors.length ? 'error' : running ? 'running' : warnings.length ? 'warning' : 'ok';
  const detail = errors.length ? `${plural(errors.length, 'error')}${warnings.length ? `, ${plural(warnings.length, 'warning')}` : ''}.`
    : running ? runningText : warnings.length ? `${plural(warnings.length, 'warning')}; they do not block release.` : okText;
  return { id, label, state, detail, issues: [...errors, ...warnings] };
}

export function releaseStatus(build: Readonly<Build>, machine: MachineProfile, issues: Issue[], progress: { inspecting: boolean; measuring: boolean; checkingPlacement: boolean }): ReleaseStatus {
  const vol = effectiveVolume(machine, build.machineOverrides.buildVolume);
  const n = Object.keys(build.instances).length;
  const checks: ReleaseCheck[] = [
    { id: 'parts', label: 'Parts in the build', state: n ? 'ok' : 'error', detail: n ? `${plural(n, 'part')} placed.` : 'Import parts first.', issues: [] },
    { id: 'machine', label: 'Machine and build volume', state: vol.known ? 'ok' : 'error',
      detail: vol.known ? `${machine.vendor} ${machine.model}, ${fmtLengths([vol.size.x, vol.size.y, vol.size.z])}${vol.userEntered ? ' (entered by you)' : ''}.` : 'The build volume is unknown. Enter it in the Machine stage.', issues: [] },
    n ? group('mesh', 'Mesh quality', issues.filter((i) => MESH_KINDS.has(i.kind)), progress.inspecting || progress.measuring, 'Every part is closed, consistently oriented and thick enough.', 'Still checking meshes and wall thickness…')
      : { id: 'mesh', label: 'Mesh quality', state: 'pending', detail: 'Checked as soon as parts are imported.', issues: [] },
    n ? group('placement', 'Placement', issues.filter((i) => !MESH_KINDS.has(i.kind)), progress.checkingPlacement, 'Every part is inside the volume, with no overlaps and the minimum spacing kept.', 'Still checking overlaps and spacing…')
      : { id: 'placement', label: 'Placement', state: 'pending', detail: 'Checked as soon as parts are placed.', issues: [] },
  ];
  // a failing check without issues of its own (no parts, unknown volume) counts as one error
  const errors = issues.filter((i) => i.severity === 'error').length + checks.filter((c) => c.state === 'error' && c.issues.length === 0).length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const running = checks.some((c) => c.state === 'running');
  return { ready: checks.every((c) => c.state === 'ok' || c.state === 'warning'), running, checks, errors, warnings };
}
