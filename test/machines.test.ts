import { describe, expect, it, beforeEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import '../src/core/commands';
import { MACHINES, effectiveVolume, getMachine } from '../src/machines';
import { parseMachineProfile } from '../src/machines/schema';
import { scene, run, undo, resetScene } from '../src/core/model/store';

beforeEach(resetScene);

describe('machine profiles', () => {
  it('every profile file validates and none claims to be verified without a source', () => {
    const dir = 'src/machines/profiles';
    for (const f of readdirSync(dir)) {
      const m = parseMachineProfile(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));
      expect(`${m.id}.json`).toBe(f);
      if (m.verified) expect(m.source).toBeTruthy();
    }
  });
  it('ships exactly the M1 profiles, unverified', () => {
    expect(MACHINES.map((m) => m.id).sort()).toEqual(['eos-p396', 'generic-sls']);
    for (const m of MACHINES) expect(m.verified).toBe(false);
  });
  it('rejects verified without a source and unknown keys', () => {
    const base = JSON.parse(readFileSync('src/machines/profiles/eos-p396.json', 'utf8'));
    expect(() => parseMachineProfile({ ...base, verified: true })).toThrow();
    expect(() => parseMachineProfile({ ...base, speed: 3 })).toThrow();
  });
  it('treats 0 as unknown and uses a user-entered volume only then', () => {
    const m = getMachine('eos-p396');
    expect(effectiveVolume(m).known).toBe(false);
    const v = effectiveVolume(m, { x: 100, y: 200, z: 300 });
    expect(v).toMatchObject({ known: true, userEntered: true, min: [-50, -100, 0], max: [50, 100, 300] });
    const known = { ...m, buildVolume: { x: 10, y: 10, z: 10 } };
    expect(effectiveVolume(known, { x: 100, y: 200, z: 300 }).size).toEqual({ x: 10, y: 10, z: 10 });
  });
});

describe('machine commands', () => {
  it('changes machine with undo, and the override goes with it', async () => {
    await run('machine.setBuildVolume', { x: 300, y: 300, z: 400 });
    expect(scene.getState().build.machineOverrides.buildVolume).toEqual({ x: 300, y: 300, z: 400 });
    await run('machine.select', { machineId: 'eos-p396' });
    expect(scene.getState().machine.id).toBe('eos-p396');
    expect(scene.getState().build.machineOverrides.buildVolume).toBeUndefined();
    undo();
    expect(scene.getState().machine.id).toBe('generic-sls');
    expect(scene.getState().build.machineOverrides.buildVolume).toEqual({ x: 300, y: 300, z: 400 });
  });
  it('refuses a zero dimension', async () => {
    expect(await run('machine.setBuildVolume', { x: 0, y: 300, z: 400 })).toBe(false);
    expect(scene.getState().error).toMatch(/above 0/);
  });
});
