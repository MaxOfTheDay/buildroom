import { describe, expect, it, vi, beforeEach } from 'vitest';
vi.mock('../src/app/ViewportHost', () => ({ activeViewport: undefined, activeInteraction: undefined }));
vi.mock('../src/app/PartsColumn', () => ({ openFiles: () => {} }));
vi.mock('../src/app/project', () => ({ pickProject: () => {}, saveBuild: () => {} }));
vi.mock('../src/app/samples', () => ({ addSampleBuild: () => {}, addSamples: () => {} }));
import '../src/core/commands';
import { run, scene, select, resetScene, setStage } from '../src/core/model/store';
import { actionState, runAction } from '../src/app/actions';
import { describeNest } from '../src/core/commands/ops/nest';
import { skippedText } from '../src/core/commands/ops/import';

const ids = () => Object.keys(scene.getState().build.instances);
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('locked copies are never skipped silently', () => {
  beforeEach(() => { resetScene(); setStage('place'); });
  it('names why Remove, Drop, Turn and Lay flat do nothing on locked copies', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    select(ids());
    await run('instances.setLocked', { ids: ids(), locked: true });
    for (const id of ['part.remove', 'part.dropToPlate', 'part.turnZ', 'part.layFlat']) {
      const s = actionState(id);
      expect(s.ok, id).toBe(false);
      expect(s.reason, id).toMatch(/locked: unlock to/);
    }
  });
  it('acts on the unlocked copies of a mixed selection and says how many stayed', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await run('debug.addTestBox', { at: [60, 0, 0] });
    const [a, b] = ids();
    await run('instances.setLocked', { ids: [a], locked: true });
    select([a, b]);
    expect(actionState('part.remove').ok).toBe(true);
    runAction('part.remove');
    await settle();
    expect(ids()).toEqual([a]);
    expect(scene.getState().result?.text).toMatch(/1 locked copy stayed/);
  });
});

describe('auto-nest compares with the build as it is', () => {
  const r = { unplaced: [], buildHeight: 120, density: 0.12, pass: 6, passes: 6 };
  it('says when the result is taller or lower than now', () => {
    expect(describeNest(r, { height: 80, outside: 0 })).toMatch(/Everything fits\. Build height 120 mm, 40 mm taller than now/);
    expect(describeNest(r, { height: 200, outside: 0 })).toMatch(/80 mm lower than now/);
    expect(describeNest(r, { height: 120, outside: 0 })).not.toMatch(/than now/);
  });
  it('counts copies that still do not fit against those outside now', () => {
    expect(describeNest({ ...r, unplaced: ['x', 'y'] }, { height: 100, outside: 1 })).toMatch(/^2 copies do not fit \(1 now\)/);
    expect(describeNest(r, { height: 100, outside: 3 })).toMatch(/^Everything fits \(3 copies outside now\)/);
  });
  it('a nest of some copies says what moves and what stays outside, with no density of the moved copies only', () => {
    const some = describeNest(r, { height: 100, outside: 1, moving: 2, staysOutside: 2 });
    expect(some).toMatch(/^Moves 2 copies, all inside\. 2 other copies stay outside\. Build height 120 mm/);
    expect(some).not.toMatch(/density|Everything fits/);
    expect(describeNest({ ...r, unplaced: ['x'] }, { height: 100, outside: 0, moving: 3, staysOutside: 0 })).toMatch(/^1 copy of 3 copies does not fit\./);
  });
});

describe('import names the files it skipped', () => {
  it('one or several', () => {
    expect(skippedText([{ file: 'a.stl', ok: true, message: '' }])).toBe('');
    expect(skippedText([{ file: 'a.stl', ok: true, message: '' }, { file: 'notes.txt', ok: false, message: 'unsupported file type' }])).toBe('notes.txt skipped: unsupported file type');
    expect(skippedText([{ file: 'x.doc', ok: false, message: 'm1' }, { file: 'y.doc', ok: false, message: 'm2' }])).toBe('2 files skipped (x.doc: m1; y.doc: m2)');
  });
});
