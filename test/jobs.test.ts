import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, select, resetScene, startJob, cancelJob } from '../src/core/model/store';
import { setScaler } from '../src/core/commands/ops/scale';
import { abortable } from '../src/core/commands/abortable';
import { meshes } from '../src/geometry/client';

let release: () => void = () => {};
setScaler(async (meshId) => {
  await new Promise<void>((r) => { release = r; });
  const b = meshes.buffers(meshId)!;
  meshes.add('mesh_late', b.positions.slice(), [b.lods[0]]);
  return { meshId: 'mesh_late' };
});
beforeEach(resetScene);
const st = () => scene.getState();
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('jobs', () => {
  it('a running command is a job; Cancel returns at once without waiting for the worker', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    const before = st().build.parts[pid].meshId;
    select(Object.keys(st().build.instances));
    const scaling = run('parts.scale', { partIds: [pid], factors: [2, 2, 2] });
    await tick();
    expect(st().jobs.map((j) => j.label)).toEqual(['Scale part']);
    cancelJob(st().jobs[0].id);
    expect(st().jobs[0].message).toBe('Cancelling…');
    expect(await scaling).toBe(false); // the worker never answered
    expect(st().jobs).toHaveLength(0);
    expect(st().build.parts[pid].meshId).toBe(before);
    expect(st().historyLabels.map((h) => h.label)).toEqual(['Add test box']);
    release(); // the late result changes nothing
    await tick();
    expect(st().build.parts[pid].meshId).toBe(before);
  });

  it('other work (export) can show as a job', async () => {
    const job = startJob('Exporting 3MF build');
    job.progress(0.5, 'Writing 3MF…');
    expect(st().jobs[0]).toMatchObject({ label: 'Exporting 3MF build', fraction: 0.5, message: 'Writing 3MF…' });
    const never = new Promise<string>(() => {});
    const waiting = abortable(never, job.signal);
    cancelJob(st().jobs[0].id);
    expect(await waiting).toBeUndefined();
    job.end();
    expect(st().jobs).toHaveLength(0);
  });
});
