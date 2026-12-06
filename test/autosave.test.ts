import { describe, expect, it, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import '../src/core/commands';
import { scene, run, resetScene, undo, cancelJob } from '../src/core/model/store';
import { meshes } from '../src/geometry/client';
import { AutosaveDb, NEWER_DATA } from '../src/io/autosave-db';
import { startAutosave, autosaveStore, type AutosaveBackend } from '../src/app/autosave';
import { toManifest, PROJECT_VERSION } from '../src/io/project';

const st = () => scene.getState();
const meshOf = (id: string) => { const b = meshes.buffers(id); return b && { positions: b.positions, indices: b.lods[0] }; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await wait(5); expect(f()).toBe(true); };

/** The worker's job, done in-process: same database code, meshes from the main-thread registry. */
function backendOn(db: AutosaveDb): AutosaveBackend & { writes: number[] } {
  const writes: number[] = [];
  return {
    writes,
    async save(s) { const r = await db.save(s, meshOf); writes.push(r.wroteMeshes); return r; },
    async load() {
      const r = await db.load();
      if (!r) return undefined;
      return { saved: r.saved, missing: r.saved.meshIds.filter((id) => !r.meshes.has(id)),
        meshes: [...r.meshes].map(([meshId, m]) => ({ meshId, positions: m.positions, lods: [m.indices], bounds: { min: [0, 0, 0] as [number, number, number], max: [1, 1, 1] as [number, number, number] } })) };
    },
  };
}

beforeEach(() => { resetScene(); autosaveStore.setState({ status: 'starting' }, true); });

describe('autosave database', () => {
  it('writes each mesh once, drops meshes the build no longer uses, and loads it back', async () => {
    const db = new AutosaveDb(new IDBFactory());
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await run('debug.addTestBox', { at: [50, 0, 0] });
    let { manifest, meshIds } = toManifest(st().build);
    expect((await db.save({ manifest, meshIds, savedAt: 1 }, meshOf)).wroteMeshes).toBe(2);
    expect((await db.save({ manifest, meshIds, savedAt: 2 }, meshOf)).wroteMeshes).toBe(0);
    await run('instances.delete', { ids: [Object.keys(st().build.instances)[1]] }).catch(() => false);
    const keepPart = Object.values(st().build.parts)[0];
    ({ manifest, meshIds } = toManifest({ ...st().build, parts: { [keepPart.id]: keepPart }, instances: Object.fromEntries(Object.entries(st().build.instances).filter(([, i]) => i.partId === keepPart.id)) }));
    await db.save({ manifest, meshIds, savedAt: 3 }, meshOf);
    const r = (await db.load())!;
    expect(r.saved.savedAt).toBe(3);
    expect([...r.meshes.keys()]).toEqual([keepPart.meshId]);
    expect(Array.from(r.meshes.get(keepPart.meshId)!.positions)).toEqual(Array.from(meshOf(keepPart.meshId)!.positions));
    // a fresh connection (new page) sees the same
    const again = await new AutosaveDb((db as unknown as { factory: IDBFactory }).factory).load();
    expect(again?.meshes.size).toBe(1);
  });
});

describe('autosave and restore', () => {
  it('saves after a change and restores the build in a new session, without an undo entry', async () => {
    const db = new AutosaveDb(new IDBFactory());
    const backend = backendOn(db);
    let stop = startAutosave({ backend, delayMs: 10, lock: false });
    await until(() => autosaveStore.getState().status === 'saved');
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 3 });
    await run('build.rename', { name: 'Night shift' });
    await run('build.setSettings', { minWall: 1.2, spacing: 5 });
    await until(() => autosaveStore.getState().status === 'saved' && backend.writes.length > 0);
    await wait(30);
    const saved = st().build;
    stop();

    // "reload": empty store, the main-thread registry keeps nothing the test needs
    resetScene();
    autosaveStore.setState({ status: 'starting' }, true);
    stop = startAutosave({ backend, delayMs: 10, lock: false });
    await until(() => autosaveStore.getState().status === 'saved');
    expect(st().build.name).toBe('Night shift');
    expect(Object.keys(st().build.instances).sort()).toEqual(Object.keys(saved.instances).sort());
    for (const [id, i] of Object.entries(saved.instances)) expect(Array.from(st().build.instances[id].transform)).toEqual(Array.from(i.transform));
    expect(st().canUndo).toBe(false);
    expect(st().build.settings).toMatchObject({ minWall: 1.2, spacing: 5 }); // settings are build data now
    expect(st().result?.text).toMatch(/^Restored Night shift, saved /);
    expect(st().result?.action?.label).toBe('Start new');

    // Start new: an empty build, undoable, and autosaved too
    st().result!.action!.run();
    await until(() => Object.keys(st().build.parts).length === 0);
    expect(st().canUndo).toBe(true);
    undo();
    expect(Object.keys(st().build.instances)).toHaveLength(3);
    stop();
  });

  it('does not say saved while a change made during a save is still waiting for its own', async () => {
    const db = new AutosaveDb(new IDBFactory());
    const backend = backendOn(db);
    let release = () => {};
    const save = backend.save;
    backend.save = async (s) => { await new Promise<void>((r) => { release = r; }); return save(s); };
    const stop = startAutosave({ backend, delayMs: 200, lock: false });
    await until(() => autosaveStore.getState().status === 'saved');
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await wait(260); // the first save is being written
    await run('build.rename', { name: 'Second change' }); // its save waits out the 200 ms pause
    release();
    await wait(20);
    // the first write finished, the rename is not written yet: closing now must still ask
    expect(autosaveStore.getState().status).toBe('saving');
    await wait(220);
    release();
    await until(() => autosaveStore.getState().status === 'saved');
    stop();
  });

  it('keeps the user\'s build when they start before the restore arrives', async () => {
    const db = new AutosaveDb(new IDBFactory());
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const { manifest, meshIds } = toManifest(st().build);
    await db.save({ manifest, meshIds, savedAt: 1 }, meshOf);
    resetScene();
    const slow = backendOn(db);
    const load = slow.load;
    slow.load = async () => { await wait(30); return load(); };
    const stop = startAutosave({ backend: slow, delayMs: 10, lock: false });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await run('build.rename', { name: 'Mine' });
    await wait(60);
    expect(st().build.name).toBe('Mine');
    stop();
  });

  it('restores as a job: the job strip names it, and Cancel starts with an empty build', async () => {
    const db = new AutosaveDb(new IDBFactory());
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const { manifest, meshIds } = toManifest(st().build);
    await db.save({ manifest, meshIds, savedAt: 1 }, meshOf);
    resetScene();
    autosaveStore.setState({ status: 'starting' }, true);
    const slow = backendOn(db);
    const load = slow.load;
    slow.load = async () => { await wait(30); return load(); };
    const stop = startAutosave({ backend: slow, delayMs: 10, lock: false });
    await until(() => st().jobs.length === 1);
    expect(st().jobs[0].label).toBe('Restoring the last build');
    cancelJob(st().jobs[0].id);
    await until(() => autosaveStore.getState().status === 'saved');
    expect(st().jobs).toHaveLength(0);
    expect(Object.keys(st().build.parts)).toHaveLength(0);
    stop();
  });
});

describe('autosave next to a newer Buildroom', () => {
  it('never restores or overwrites a build saved in a newer format', async () => {
    const factory = new IDBFactory();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const { manifest, meshIds } = toManifest(st().build);
    await new AutosaveDb(factory).save({ manifest: { ...manifest, version: PROJECT_VERSION + 1 }, meshIds, savedAt: 1 }, meshOf);
    const db = new AutosaveDb(factory);
    await expect(db.load()).rejects.toThrow(NEWER_DATA);
    await expect(db.save({ manifest, meshIds, savedAt: 2 }, meshOf)).rejects.toThrow(NEWER_DATA);
    const still = await new AutosaveDb(factory).load().catch((e: Error) => e.message);
    expect(still).toBe(NEWER_DATA); // the newer build is still there, untouched
  });

  it('steps aside when a newer version upgrades the database, and refuses an older connection after', async () => {
    const factory = new IDBFactory();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const { manifest, meshIds } = toManifest(st().build);
    const db = new AutosaveDb(factory);
    await db.save({ manifest, meshIds, savedAt: 1 }, meshOf);
    // a newer Buildroom opens version 2: the old connection must close rather than block it
    const upgraded = await new Promise<IDBDatabase>((res, rej) => { const r = factory.open('buildroom', 2); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked')); });
    upgraded.close();
    await expect(db.save({ manifest, meshIds, savedAt: 2 }, meshOf)).rejects.toThrow(NEWER_DATA);
    await expect(new AutosaveDb(factory).load()).rejects.toThrow(NEWER_DATA); // version 1 can't open version 2
  });
});
