/**
 * Every registered command, applied and then undone, gives back exactly the build it started from
 * (and redo gives back the result). New commands must add a row here, or name the test that covers them.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { allCommands } from '../src/core/commands/registry';
import { scene, run, undo, redo, select, resetScene } from '../src/core/model/store';
import { translation } from '../src/core/model/build';
import type { Build } from '../src/core/model/types';

beforeEach(resetScene);
const st = () => scene.getState();
const ids = () => Object.keys(st().build.instances);
const partId = () => Object.keys(st().build.parts)[0];

async function setup() {
  await run('machine.select', { machineId: 'generic-sls' });
  await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
  await run('debug.addTestBox', { at: [0, 0, 5] });
  await run('debug.addTestBox', { at: [60, 0, 0] });
  select(ids());
}

/** Params for each command, given the setup above (undefined = the command's defaults). */
const cases: Record<string, (() => unknown) | { covered: string }> = {
  'debug.addTestBox': () => ({ at: [-60, 0, 0] }),
  'parts.setQuantity': () => ({ partId: partId(), quantity: 4 }),
  'instances.setLocked': () => undefined,
  'build.rename': () => ({ name: 'Tray 7' }),
  'machine.select': () => ({ machineId: 'eos-p396' }),
  'machine.setBuildVolume': () => ({ x: 250, y: 250, z: 250 }),
  'instances.delete': () => undefined,
  'instances.duplicate': () => undefined,
  'instances.dropToFloor': () => undefined,
  'instances.dropCopies': () => ({ ids: ids() }),
  'instances.arrange': () => undefined,
  'instances.move': () => ({ transforms: Object.fromEntries(ids().map((id, k) => [id, Array.from(translation([k * 40, 20, 0]))])) }),
  'instances.rotate': () => ({ transforms: Object.fromEntries(ids().map((id) => [id, [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]])) }),
  'instances.scale': () => ({ transforms: Object.fromEntries(ids().map((id) => [id, Array.from(translation([0, 0, 0])).map((v, k) => (k === 0 ? 2 : v))])) }),
  'instances.turn': () => ({ axis: 'x', degrees: 90 }),
  'instances.layFlat': () => ({ ids: ids(), localNormal: [1, 0, 0] }),
  'parts.import': { covered: 'needs files read by the worker: test/import.test.ts, samples' },
  'parts.cut': { covered: 'test/cut.test.ts (apply + undo through its runner)' },
  'parts.scale': { covered: 'test/scale.test.ts' },
  'parts.setUnits': { covered: 'test/units.test.ts' },
  'parts.repair': { covered: 'test/repair.test.ts' },
  'instances.label': { covered: 'test/label.test.ts' },
  'build.autoNest': { covered: 'test/nest.test.ts' },
  'build.open': { covered: 'test/project.test.ts (reads a project file through its reader)' },
  'build.new': () => undefined,
  'build.setSettings': () => ({ minWall: 1.2, spacing: 5 }),
  'parts.rename': () => ({ partId: partId(), name: 'Bracket B' }),
  'parts.acceptIssue': () => ({ partIds: [partId()], kind: 'thin-wall', accepted: true }),
};

describe('every command undoes to the build it started from', () => {
  it('has a case for every registered command', () => {
    const missing = allCommands().map((c) => c.id).filter((id) => !(id in cases));
    expect(missing, `add these to the cases in ${'test/undo-all.test.ts'}`).toEqual([]);
  });

  for (const [id, c] of Object.entries(cases)) {
    if (typeof c !== 'function') continue;
    it(id, async () => {
      await setup();
      const before: Build = st().build;
      const snapshot = structuredClone(before);
      expect(await run(id, c())).toBe(true);
      const after = st().build;
      expect(after).not.toBe(before);
      const afterSnapshot = structuredClone(after);
      undo();
      expect(st().build).toEqual(snapshot);
      redo();
      expect(st().build).toEqual(afterSnapshot);
    });
  }
});
