import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/app/ViewportHost', () => ({ activeViewport: undefined, activeInteraction: undefined }));
vi.mock('../src/app/PartsColumn', () => ({ openFiles: () => {} }));
vi.mock('../src/app/project', () => ({ pickProject: () => {}, saveBuild: () => {} }));
vi.mock('../src/app/samples', () => ({ loadSamples: () => {} }));
import '../src/core/commands';
import { scene, run, select, resetScene, loadBuild, undo } from '../src/core/model/store';
import { emptyBuild } from '../src/core/model/build';
import { hiddenIds, hide, isolate, show, showAll } from '../src/core/model/visibility';
import { actionState, matchesKeys, runAction } from '../src/app/actions';

const st = () => scene.getState();
const ids = () => Object.keys(st().build.instances);

describe('hide, isolate, show all (view state)', () => {
  beforeEach(async () => {
    resetScene();
    showAll();
    for (const x of [0, 50, 100]) await run('debug.addTestBox', { at: [x, 0, 0] });
  });

  it('hides copies without a command: no undo entry, the build is unchanged, hidden copies leave the selection', () => {
    const [a, b] = ids();
    select([a, b]);
    const build = st().build, canUndo = st().canUndo;
    hide([a]);
    expect(hiddenIds()).toEqual([a]);
    expect(st().build).toBe(build);
    expect(st().canUndo).toBe(canUndo);
    expect(st().selection).toEqual([b]);
    show([a]);
    expect(hiddenIds()).toEqual([]);
  });

  it('isolates the selection and shows everything again', () => {
    const [a, b, c] = ids();
    isolate([a]);
    expect(hiddenIds().sort()).toEqual([b, c].sort());
    showAll();
    expect(hiddenIds()).toEqual([]);
  });

  it('removed copies drop out, and a new session shows everything', async () => {
    const [a, b] = ids();
    hide([a, b]);
    select([b]);
    hide([b]);
    await undo(); // the last box comes off the build: b and a stay, the third box was never hidden
    expect(hiddenIds().sort()).toEqual([a, b].sort());
    await loadBuild({ ...emptyBuild(st().machine.id, st().machine.technology), name: 'x' });
    expect(hiddenIds()).toEqual([]);
  });

  it('the actions follow the selection and the hidden count (H, Shift+H, Alt+H)', () => {
    const [a] = ids();
    select([]);
    expect(actionState('view.hide').visible).toBe(false);
    expect(actionState('view.showAll').visible).toBe(false);
    select([a]);
    expect(runAction('view.isolate')).toBe(true);
    expect(hiddenIds()).toHaveLength(2);
    // isolating again would change nothing: not offered
    expect(actionState('view.isolate').visible).toBe(false);
    expect(runAction('view.hide')).toBe(true);
    expect(hiddenIds()).toHaveLength(3);
    expect(runAction('view.showAll')).toBe(true);
    expect(hiddenIds()).toHaveLength(0);
    const ev = (key: string, m: Partial<KeyboardEvent> = {}) => ({ key, code: `Key${key.toUpperCase()}`, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });
    expect(matchesKeys('H', ev('h'))).toBe(true);
    expect(matchesKeys('H', ev('H', { shiftKey: true }))).toBe(false);
    expect(matchesKeys('Shift+H', ev('H', { shiftKey: true }))).toBe(true);
    // a Mac types '˙' for Alt+H: the physical key still matches
    expect(matchesKeys('Alt+H', { ...ev('˙', { altKey: true }), code: 'KeyH' })).toBe(true);
    expect(matchesKeys('H', { ...ev('˙', { altKey: true }), code: 'KeyH' })).toBe(false);
  });
});
