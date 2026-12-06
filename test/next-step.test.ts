import { beforeEach, describe, expect, it } from 'vitest';
import '../src/core/commands';
import { resetScene, run, scene } from '../src/core/model/store';
import { releaseStatus } from '../src/core/stages/release';
import { autoPlaceDone, nextStep, type NextStepInput } from '../src/core/guide/next-step';
import type { Issue, StageId } from '../src/core/model/types';

beforeEach(resetScene);
const idle = { inspecting: false, measuring: false, checkingPlacement: false };
const stages: StageId[] = ['inspect', 'place', 'export'];
const label = (s: StageId) => s[0].toUpperCase() + s.slice(1);

function input(stage: StageId, issues: Issue[], o: Partial<NextStepInput> = {}, progress = idle): NextStepInput {
  const st = scene.getState();
  return { build: st.build, stage, stages, issues, release: releaseStatus(st.build, st.machine, issues, progress), stageLabel: label,
    autoPlace: { commandId: 'build.autoNest', label: 'Auto-nest build', done: false }, partName: () => 'Bell', ...o };
}
const box = async (n = 1) => { for (let k = 0; k < n; k++) await run('debug.addTestBox', { at: [k * 40, 0, 0] }); };
const err = (id: string, kind: string, partId: string, fix?: string): Issue => ({ id, severity: 'error', kind, partId, title: kind, fixCommandId: fix });

describe('next step', () => {
  it('says nothing on an empty build', () => {
    expect(nextStep(input('inspect', [])).kind).toBe('none');
  });

  it('asks for the build volume first when it is unknown', async () => {
    await run('machine.select', { machineId: 'generic-sls' });
    await box();
    expect(nextStep(input('inspect', [err('a', 'open-edges', 'p1', 'parts.repair')]))).toMatchObject({ kind: 'machine' });
  });

  it('repairs every repairable part in one step, before anything else', async () => {
    await box();
    const issues = [err('a', 'open-edges', 'p1', 'parts.repair'), err('b', 'flipped-normals', 'p2', 'parts.repair'), err('c', 'flipped-normals', 'p2', 'parts.repair'),
      err('d', 'non-manifold', 'p3'), { id: 'u', severity: 'warning', kind: 'units', partId: 'p4', title: 'tiny', fixCommandId: 'parts.setUnits' } as Issue];
    expect(nextStep(input('export', issues))).toEqual({ kind: 'command', commandId: 'parts.repair', label: 'Repair 2 parts', partIds: ['p1', 'p2'] });
    expect(nextStep(input('export', issues.slice(0, 1)))).toMatchObject({ label: 'Repair Bell', partIds: ['p1'] });
  });

  it('then scales a part in the wrong units, then shows what only CAD can fix', async () => {
    await box();
    const units = { id: 'u', severity: 'warning', kind: 'units', partId: 'p4', title: 'tiny', fixCommandId: 'parts.setUnits' } as Issue;
    expect(nextStep(input('inspect', [units, err('d', 'non-manifold', 'p3')]))).toEqual({ kind: 'command', commandId: 'parts.setUnits', label: 'Set units of "Bell"', partIds: ['p4'] });
    expect(nextStep(input('inspect', [err('d', 'non-manifold', 'p3')]))).toEqual({ kind: 'issue', issueId: 'd', label: 'Show issue' });
  });

  it('fixes placement errors by nesting only the copies they name', async () => {
    await box(3);
    const [a, b] = Object.keys(scene.getState().build.instances);
    const overlap: Issue = { id: 'o', severity: 'error', kind: 'collision', title: 'overlap', instanceId: a, others: [b], fixCommandId: 'build.autoNest' };
    const step = nextStep(input('export', [overlap]));
    expect(step).toMatchObject({ kind: 'command', commandId: 'build.autoNest', label: 'Nest 2 copies apart' });
    expect(step.kind === 'command' && step.target?.instanceIds).toEqual([a, b]);
    // in Place the stage's own fix goes before a mesh error only the source can fix
    expect(nextStep(input('place', [err('d', 'non-manifold', 'p3'), overlap]))).toMatchObject({ label: 'Nest 2 copies apart' });
    expect(nextStep(input('export', [err('d', 'non-manifold', 'p3'), overlap]))).toMatchObject({ kind: 'issue' });
  });

  it('puts a placement fix first when it unblocks more copies than repair (a smaller machine)', async () => {
    await box(3);
    const b = scene.getState().build;
    const [a, c2, c3] = Object.keys(b.instances);
    const pa = b.instances[a].partId;
    const outside = [a, c2, c3].map((id): Issue => ({ id: `${id}:volume`, severity: 'error', kind: 'out-of-volume', instanceId: id, partId: b.instances[id].partId, title: 'out', fixCommandId: 'build.autoNest' }));
    const repair = err('r', 'open-edges', pa, 'parts.repair');
    expect(nextStep(input('inspect', [repair, ...outside]))).toMatchObject({ kind: 'command', commandId: 'build.autoNest' });
    // one copy outside, one part to repair: repair stays first
    expect(nextStep(input('inspect', [repair, outside[1]]))).toMatchObject({ commandId: 'parts.repair' });
  });

  it('waits while checks run and nothing blocks yet', async () => {
    await box();
    expect(nextStep(input('inspect', [], {}, { ...idle, measuring: true }))).toEqual({ kind: 'wait', label: 'Checking…' });
  });

  it('walks a clean build through the workflow, auto-nesting once in Place', async () => {
    await box(3);
    expect(nextStep(input('inspect', []))).toEqual({ kind: 'stage', stage: 'place', label: 'Place' });
    expect(nextStep(input('place', []))).toMatchObject({ kind: 'command', commandId: 'build.autoNest' });
    expect(nextStep(input('place', [], { autoPlace: { commandId: 'build.autoNest', label: 'Auto-nest build', done: true } }))).toEqual({ kind: 'stage', stage: 'export', label: 'Export' });
    expect(nextStep(input('export', []))).toEqual({ kind: 'none' });
  });

  it('does not suggest auto-nest for a single copy, or for a technology without one', async () => {
    await box(1);
    expect(nextStep(input('place', []))).toMatchObject({ kind: 'stage', stage: 'export' });
    await box(1);
    expect(nextStep(input('place', [], { autoPlace: undefined }))).toMatchObject({ kind: 'stage', stage: 'export' });
  });

  it('warnings never block the walk', async () => {
    await box(1);
    const thin: Issue = { id: 't', severity: 'warning', kind: 'thin-wall', partId: 'p', title: 'thin' };
    expect(nextStep(input('place', [thin], { autoPlace: undefined }))).toMatchObject({ kind: 'stage', stage: 'export' });
  });
});

describe('auto-place done', () => {
  const e = (commandId: string, undone = false) => ({ commandId, undone });
  it('is done after a nest, undone by new copies or undo', () => {
    expect(autoPlaceDone([e('parts.import')], 'build.autoNest')).toBe(false);
    expect(autoPlaceDone([e('parts.import'), e('build.autoNest'), e('parts.repair')], 'build.autoNest')).toBe(true);
    expect(autoPlaceDone([e('parts.import'), e('build.autoNest'), e('parts.setQuantity')], 'build.autoNest')).toBe(false);
    expect(autoPlaceDone([e('parts.import'), e('build.autoNest', true)], 'build.autoNest')).toBe(false);
  });
});
