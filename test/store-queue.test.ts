/** The command queue and the result toast stay truthful when steps follow each other or one fails. */
import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene, undoResult, settled } from '../src/core/model/store';

beforeEach(resetScene);
const st = () => scene.getState();
const copies = () => Object.keys(st().build.instances).length;

async function twoBoxes() {
  await run('machine.select', { machineId: 'generic-sls' });
  await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
  await run('debug.addTestBox', { at: [0, 0, 0] });
  await run('debug.addTestBox', { at: [60, 0, 0] });
}

describe('result toast', () => {
  it("goes when a later step is taken, so its Undo can't take back that step instead", async () => {
    await twoBoxes();
    select([Object.keys(st().build.instances)[0]]);
    expect(await run('instances.delete')).toBe(true); // announced: toast with Undo
    const r = st().result!;
    expect(r).toBeDefined();
    expect(await run('build.rename', { name: 'Tray' })).toBe(true); // not announced
    expect(st().result).toBeUndefined();
    // a stale toast's Undo (still on screen in an old render) does nothing and says so
    expect(undoResult(r.id)).toBe(false);
    expect(st().build.name).toBe('Tray');
    expect(copies()).toBe(1);
  });
  it('undoes its own step while it is the newest', async () => {
    await twoBoxes();
    select([Object.keys(st().build.instances)[0]]);
    await run('instances.delete');
    expect(undoResult(st().result!.id)).toBe(true);
    expect(copies()).toBe(2);
  });
});

describe('command queue', () => {
  it('keeps running commands after a queued undo failed', async () => {
    await twoBoxes();
    // a listener that throws on the undo of the rename (a store listener error, an invalid patch …)
    const stop = scene.subscribe((s, prev) => { if (prev.build.name === 'A' && s.build.name !== 'A') throw new Error('listener broke'); });
    const slow = run('build.rename', { name: 'A' }); // the undo below queues behind it
    undo();
    await slow;
    await settled();
    stop();
    expect(st().error).toMatch(/listener broke/);
    // before: the rejected queue swallowed every later command, which never ran nor resolved
    expect(await Promise.race([run('build.rename', { name: 'B' }), new Promise((r) => setTimeout(() => r('stuck'), 500))])).toBe(true);
    expect(st().build.name).toBe('B');
  });
});
