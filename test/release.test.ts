import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, resetScene } from '../src/core/model/store';
import { releaseStatus } from '../src/core/stages/release';
import type { Issue } from '../src/core/model/types';

beforeEach(resetScene);
const st = () => scene.getState();
const idle = { inspecting: false, measuring: false, checkingPlacement: false };

describe('pre-flight', () => {
  it('blocks on no parts and an unknown volume', async () => {
    await run('machine.select', { machineId: 'generic-sls' });
    const r = releaseStatus(st().build, st().machine, [], idle);
    expect(r.ready).toBe(false);
    expect(r.checks.find((c) => c.id === 'parts')!.state).toBe('error');
    expect(r.checks.find((c) => c.id === 'machine')!.state).toBe('error');
    // nothing to check yet: not green, and both blocking checks count as errors
    expect(r.checks.find((c) => c.id === 'mesh')!.state).toBe('pending');
    expect(r.checks.find((c) => c.id === 'placement')!.state).toBe('pending');
    expect(r.errors).toBe(2);
  });

  it('is ready with warnings only, blocked by errors, and waits for running checks', async () => {
    await run('machine.select', { machineId: 'eos-p396' });
    await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const warn: Issue = { id: 'w', severity: 'warning', kind: 'spacing', message: 'close' };
    const err: Issue = { id: 'e', severity: 'error', kind: 'open-edges', message: 'open' };
    expect(releaseStatus(st().build, st().machine, [warn], idle).ready).toBe(true);
    const blocked = releaseStatus(st().build, st().machine, [warn, err], idle);
    expect(blocked.ready).toBe(false);
    expect(blocked.checks.find((c) => c.id === 'mesh')!.state).toBe('error');
    expect(blocked.checks.find((c) => c.id === 'placement')!.state).toBe('warning');
    const running = releaseStatus(st().build, st().machine, [], { ...idle, checkingPlacement: true });
    expect(running.ready).toBe(false);
    expect(running.running).toBe(true);
  });
});
