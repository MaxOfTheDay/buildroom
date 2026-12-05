import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, redo, resetScene, goToHistory } from '../src/core/model/store';

beforeEach(resetScene);

describe('command history', () => {
  it('applies, undoes and redoes a command', async () => {
    expect(await run('debug.addTestBox')).toBe(true);
    expect(await run('debug.addTestBox')).toBe(true);
    const s = scene.getState();
    expect(Object.keys(s.build.instances)).toHaveLength(2);
    expect(s.selection).toHaveLength(1);
    undo();
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(1);
    expect(scene.getState().canRedo).toBe(true);
    undo();
    expect(Object.keys(scene.getState().build.parts)).toHaveLength(0);
    expect(scene.getState().canUndo).toBe(false);
    redo(); redo();
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(2);
    expect(scene.getState().historyLabels.map((h) => h.undone)).toEqual([false, false]);
  });

  it('goes back to any step and forward again (history menu)', async () => {
    for (let i = 0; i < 4; i++) await run('debug.addTestBox');
    const count = () => Object.keys(scene.getState().build.instances).length;
    goToHistory(1);
    expect(count()).toBe(1);
    expect(scene.getState().historyLabels.map((h) => h.undone)).toEqual([false, true, true, true]);
    goToHistory(3);
    expect(count()).toBe(3);
    goToHistory(0);
    expect(count()).toBe(0);
    goToHistory(99);
    expect(count()).toBe(4);
  });

  it('renames the build as one undo step and ignores empty names', async () => {
    expect(scene.getState().build.name).toBe('Untitled build');
    await run('build.rename', { name: ' Tray A ' });
    expect(scene.getState().build.name).toBe('Tray A');
    await run('build.rename', { name: '   ' });
    expect(scene.getState().build.name).toBe('Tray A');
    expect(scene.getState().historyLabels.map((h) => h.label)).toEqual(['Rename build']);
    undo();
    expect(scene.getState().build.name).toBe('Untitled build');
  });

  it('drops the redo branch on a new command', async () => {
    await run('debug.addTestBox');
    await run('debug.addTestBox');
    undo();
    await run('debug.addTestBox');
    expect(scene.getState().canRedo).toBe(false);
    expect(scene.getState().historyLabels).toHaveLength(2);
  });

  it('never mutates a previous build object', async () => {
    await run('debug.addTestBox');
    const before = scene.getState().build;
    const snapshot = JSON.stringify(Object.keys(before.instances));
    await run('debug.addTestBox');
    expect(JSON.stringify(Object.keys(before.instances))).toBe(snapshot);
  });
});
