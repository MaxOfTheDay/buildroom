import { describe, expect, it, beforeEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import '../src/core/commands';
import { DEFAULT_MACHINE_ID, MACHINES, effectiveVolume, getMachine, machinesByVendor, outsideVolume, startMachineId, knownMachineId, GENERIC_MACHINE_ID } from '../src/machines';
import { parseMachineProfile } from '../src/machines/schema';
import { scene, run, undo, resetScene } from '../src/core/model/store';
import { resetSettings, setSetting } from '../src/core/settings';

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
  it('ships generic SLS plus one profile per row of the research table, all unverified', () => {
    const rows = readFileSync('docs/research/pbf-build-volumes.csv', 'utf8').trim().split('\n').length - 1;
    expect(MACHINES.length).toBe(rows + 1);
    expect(MACHINES[0].id).toBe('generic-sls');
    for (const m of MACHINES) expect(m.verified).toBe(false);
  });
  it('every known build volume names its source URL and status; generic stays unknown', () => {
    for (const m of MACHINES) {
      if (m.id === 'generic-sls') { expect(m.buildVolume).toEqual({ x: 0, y: 0, z: 0 }); continue; }
      expect(m.source).toMatch(/^https:\/\//);
      expect(['manufacturer', 'unconfirmed']).toContain(m.sourceStatus);
      // nothing beyond the researched build volume is filled in
      expect(m.defaults).toEqual({ minSpacing: 0, layerThickness: 0 });
      expect(m.materials).toEqual([]);
    }
    const unconfirmed = MACHINES.filter((m) => m.sourceStatus === 'unconfirmed').map((m) => m.id).sort();
    expect(unconfirmed).toEqual(['hp-jet-fusion-4200', 'prodways-promaker-p1000', 'prodways-promaker-p1000-x', 'prodways-promaker-p2000-ht', 'sintratec-s3-mcu-220', 'sintratec-s3-s2-mcu-160']);
  });
  it('the default machine has a manufacturer build volume', () => {
    const m = getMachine(DEFAULT_MACHINE_ID);
    expect(m.buildVolume).toEqual({ x: 340, y: 340, z: 600 });
    expect(m.sourceStatus).toBe('manufacturer');
    expect(effectiveVolume(m).known).toBe(true);
  });
  it('groups machines by vendor for the picker', () => {
    const g = machinesByVendor();
    expect(g[0].vendor).toBe('Generic');
    expect(new Set(g.map((x) => `${x.technology}:${x.vendor}`)).size).toBe(g.length);
    // polymer machines come before metal ones
    const firstMetal = g.findIndex((x) => x.technology === 'metal-pbf');
    expect(firstMetal).toBeGreaterThan(0);
    expect(g.slice(firstMetal).every((x) => x.technology === 'metal-pbf')).toBe(true);
    expect(g.reduce((n, x) => n + x.machines.length, 0)).toBe(MACHINES.length);
  });
  it('checks a cylindrical chamber by radius and arranges inside it', () => {
    const v = effectiveVolume(getMachine('sintratec-s3-mcu-220'));
    expect(v.shape).toBe('cylinder');
    expect(v).toMatchObject({ min: [-110, -110, 0], max: [110, 110, 400] });
    const box = (h: number) => ({ min: [-h, -h, 0] as [number, number, number], max: [h, h, 10] as [number, number, number] });
    expect(outsideVolume(box(70), v)).toBe(false); // corner at 99 mm from the axis
    expect(outsideVolume(box(100), v)).toBe(true); // corner at 141 mm: inside the bounding box, outside the cylinder
    expect(v.plate.max[0]).toBeCloseTo(110 / Math.SQRT2);
    expect(outsideVolume(box(100), effectiveVolume(getMachine('eos-p396')))).toBe(false);
  });
  it('rejects verified without a source and unknown keys', () => {
    const base = JSON.parse(readFileSync('src/machines/profiles/generic-sls.json', 'utf8'));
    expect(() => parseMachineProfile({ ...base, verified: true })).toThrow();
    expect(() => parseMachineProfile({ ...base, speed: 3 })).toThrow();
  });
  it('treats 0 as unknown and uses a user-entered volume only then', () => {
    const m = getMachine('generic-sls');
    expect(effectiveVolume(m).known).toBe(false);
    const v = effectiveVolume(m, { x: 100, y: 200, z: 300 });
    expect(v).toMatchObject({ known: true, userEntered: true, min: [-50, -100, 0], max: [50, 100, 300] });
    const known = { ...m, buildVolume: { x: 10, y: 10, z: 10 } };
    expect(effectiveVolume(known, { x: 100, y: 200, z: 300 }).size).toEqual({ x: 10, y: 10, z: 10 });
  });

  it('a saved build keeps a known machine and falls back to the generic profile, never a guess', () => {
    expect(knownMachineId(DEFAULT_MACHINE_ID)).toBe(DEFAULT_MACHINE_ID);
    expect(knownMachineId('no-such-printer')).toBe(GENERIC_MACHINE_ID);
    expect(getMachine(GENERIC_MACHINE_ID).buildVolume).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe('machine commands', () => {
  it('lists metal machines but refuses to select one until a metal workflow exists', async () => {
    const metal = MACHINES.filter((m) => m.technology === 'metal-pbf');
    expect(metal.length).toBeGreaterThan(0);
    for (const m of metal) expect(m.source).toMatch(/^https:\/\//);
    const before = scene.getState().machine.id;
    expect(await run('machine.select', { machineId: 'eos-m-290' })).toBe(false);
    expect(scene.getState().machine.id).toBe(before);
  });
  it('changes machine with undo, and the override goes with it', async () => {
    await run('machine.select', { machineId: 'generic-sls' });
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
    await run('machine.select', { machineId: 'generic-sls' });
    expect(await run('machine.setBuildVolume', { x: 0, y: 300, z: 400 })).toBe(false);
    expect(scene.getState().error).toMatch(/above 0/);
  });

  it('opens new builds on the machine chosen in Settings while it exists', () => {
    const other = MACHINES.find((m) => m.id !== DEFAULT_MACHINE_ID)!.id;
    expect(startMachineId(other)).toBe(other);
    expect(startMachineId(null)).toBe(DEFAULT_MACHINE_ID);
    expect(startMachineId('removed-profile')).toBe(DEFAULT_MACHINE_ID);
  });

  it('New build opens on the machine chosen in Settings; undo restores the old build', async () => {
    await run('build.rename', { name: 'Old' });
    setSetting('defaultMachineId', 'generic-sls');
    try {
      expect(await run('build.new')).toBe(true);
      expect(scene.getState().machine.id).toBe('generic-sls');
      undo();
      expect(scene.getState().machine.id).toBe(DEFAULT_MACHINE_ID);
      expect(scene.getState().build.name).toBe('Old');
    } finally { resetSettings(); }
  });
});
