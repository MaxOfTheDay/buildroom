import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, redo, resetScene, goToHistory, undoResult } from '../src/core/model/store';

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
    expect(scene.getState().historyLabels.map((h) => h.label)).toEqual(['Rename to Tray A']);
    undo();
    expect(scene.getState().build.name).toBe('Untitled build');
  });

  it('renames a part as one undo step and ignores empty names', async () => {
    await run('debug.addTestBox');
    const pid = Object.keys(scene.getState().build.parts)[0];
    const before = scene.getState().build.parts[pid].name;
    await run('parts.rename', { partId: pid, name: '  Bauble large ' });
    expect(scene.getState().build.parts[pid].name).toBe('Bauble large');
    await run('parts.rename', { partId: pid, name: ' ' });
    expect(scene.getState().build.parts[pid].name).toBe('Bauble large');
    expect(scene.getState().historyLabels.at(-1)?.label).toBe('Rename part to Bauble large');
    undo();
    expect(scene.getState().build.parts[pid].name).toBe(before);
  });

  it('merges quick repeated quantity steps into one entry named after the change', async () => {
    await run('debug.addTestBox');
    const pid = Object.keys(scene.getState().build.parts)[0];
    const name = scene.getState().build.parts[pid].name;
    for (const q of [2, 3, 4]) await run('parts.setQuantity', { partId: pid, quantity: q });
    const labels = scene.getState().historyLabels.map((h) => h.label);
    expect(labels).toEqual(['Add test box', `${name} × 1 → 4`]);
    undo();
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(1);
    redo();
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(4);
  });

  it('announces background results with the copies they changed, and undoes them from the toast', async () => {
    await run('debug.addTestBox');
    await run('debug.addTestBox');
    const ids = Object.keys(scene.getState().build.instances);
    scene.setState({ selection: [ids[1]] });
    await run('instances.delete');
    const r = scene.getState().result!;
    expect(r.text).toMatch(/^Remove /);
    expect(r.instances).toEqual([]);
    undoResult(r.id);
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(2);
    expect(scene.getState().result).toBeUndefined();
    // a stale toast does not undo a newer step
    scene.setState({ selection: [ids[1]] });
    await run('instances.delete');
    const old = scene.getState().result!;
    await run('debug.addTestBox');
    undoResult(old.id);
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(2);
  });

  it('undo of a remove puts parts and copies back where they were in the list', async () => {
    for (let i = 0; i < 3; i++) await run('debug.addTestBox');
    const b0 = scene.getState().build;
    const parts = Object.keys(b0.parts), copies = Object.keys(b0.instances);
    scene.setState({ selection: [copies[1]] });
    await run('instances.delete');
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(2);
    undo();
    expect(Object.keys(scene.getState().build.instances)).toEqual(copies);
    expect(Object.keys(scene.getState().build.parts)).toEqual(parts);
    redo(); undo();
    expect(Object.keys(scene.getState().build.instances)).toEqual(copies);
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
