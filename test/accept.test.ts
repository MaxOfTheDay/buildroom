import { beforeEach, describe, expect, it } from 'vitest';
import '../src/core/commands';
import { meshIssues } from '../src/core/issues/mesh-issues';
import { issueCopyProblems } from '../src/core/issues/copy';
import { releaseStatus } from '../src/core/stages/release';
import { jobHtml, partRows } from '../src/io/adapters/job-summary';
import { emptyBuild, translation } from '../src/core/model/build';
import { resetScene, run, scene, undo } from '../src/core/model/store';
import type { Build, MeshInfo, MeshInspection } from '../src/core/model/types';
import { getMachine } from '../src/machines';

beforeEach(resetScene);

const ins: MeshInspection = { meshId: 'm', triangles: 100, openEdges: 0, holes: 0, nonManifoldEdges: 0, flippedTriangles: 0, degenerateTriangles: 0, shells: 1, volume: 1,
  edgeProblemTriangles: new Uint32Array(), flipped: new Uint32Array(),
  thickness: { minWall: 0.8, perTriangle: new Float32Array([0.5, 5]), done: 1, thin: new Uint32Array([0]) } };
const info: MeshInfo = { id: 'm', triangles: 100, bounds: { min: [0, 0, 0], max: [40, 40, 5] }, lodTriangles: [] };
function snowflake(accepted?: string[]): Build {
  const b = emptyBuild('eos-p396', 'polymer-pbf');
  b.parts.p = { id: 'p', name: 'Snowflake', source: { fileName: 's.stl', format: 'stl' }, unitsDetected: 'mm', meshId: 'm', quantity: 1, accepted };
  b.instances.i = { id: 'i', partId: 'p', transform: translation([0, 0, 0]), locked: false };
  return b;
}

describe('accepting a design warning', () => {
  it('lists it as accepted, counted nowhere, and keeps the copy rules', () => {
    const [open] = meshIssues(snowflake(), () => ins, () => info);
    expect(open).toMatchObject({ kind: 'thin-wall', severity: 'warning' });
    const [ok] = meshIssues(snowflake(['thin-wall']), () => ins, () => info);
    expect(ok).toMatchObject({ kind: 'thin-wall', severity: 'info', accepted: true, title: 'Thin walls, accepted' });
    expect(issueCopyProblems(ok)).toEqual([]);
    const b = snowflake(['thin-wall']);
    const r = releaseStatus(b, getMachine('eos-p396')!, [ok], { inspecting: false, measuring: false, checkingPlacement: false });
    expect(r.warnings).toBe(0);
    expect(r.checks.find((c) => c.id === 'mesh')).toMatchObject({ state: 'ok', detail: expect.stringMatching(/1 accepted$/) });
  });

  it('the job summary names it and does not count it as open', () => {
    const b = snowflake(['thin-wall']);
    const issues = meshIssues(b, () => ins, () => info);
    const ctx = { machine: getMachine('eos-p396')!, info: () => info, issues, metrics: [] };
    expect(partRows(b, ctx)[0].issues).toBe(0);
    expect(jobHtml(b, ctx, 'Job', new Date(0))).toMatch(/Accepted warnings.*Snowflake: thin walls/);
  });

  it('is one undoable step, saved on the part, and only for design warnings', async () => {
    await run('debug.addTestBox');
    const pid = Object.keys(scene.getState().build.parts)[0];
    expect(await run('parts.acceptIssue', { partIds: [pid], kind: 'thin-wall', accepted: true })).toBe(true);
    expect(scene.getState().build.parts[pid].accepted).toEqual(['thin-wall']);
    expect(scene.getState().historyLabels.at(-1)?.label).toMatch(/^Accept thin walls of /);
    undo();
    expect(scene.getState().build.parts[pid].accepted).toBeUndefined();
    expect(await run('parts.acceptIssue', { partIds: [pid], kind: 'open-edges', accepted: true })).toBe(false);
  });
});
