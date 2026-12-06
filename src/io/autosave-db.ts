/**
 * Autosave storage: the current build and its meshes in IndexedDB. Runs in the geometry worker, which
 * holds the canonical meshes, so no mesh crosses to the main thread to be saved.
 *
 * Two object stores: `builds` (key 'current': the manifest plus the mesh ids it uses) and `meshes`
 * (key = mesh id: positions + indices). Meshes never change under an id (geometry changes make new
 * ids), so each is written once; meshes the saved build no longer uses are deleted in the same
 * transaction that writes the build, so the stored build always finds its meshes.
 */
import type { Mesh } from '../geometry/mesh';
import type { Id } from '../core/model/types';
import { PROJECT_VERSION, type ProjectManifest } from './project';

export const DB_NAME = 'buildroom';
const DB_VERSION = 1;
const BUILDS = 'builds', MESHES = 'meshes', CURRENT = 'current';

/**
 * A newer Buildroom (another window, or a version this one hasn't reloaded onto) keeps its build here in a
 * format this one doesn't know: it never restores it and never writes over it.
 */
export const NEWER_DATA = 'A newer version of Buildroom keeps its build in this browser. Reload to update; until then save this build as a file.';

export interface SavedBuild {
  manifest: Omit<ProjectManifest, 'meshes'>;
  /** mesh id for each manifest mesh index */
  meshIds: Id[];
  savedAt: number;
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error ?? new Error('Autosave was interrupted'));
});

export class AutosaveDb {
  private db?: Promise<IDBDatabase>;
  /** Mesh ids known to be in the database (saves skip them). */
  private stored?: Set<Id>;
  /** Set once newer data or a newer database was seen: every later save and load refuses. */
  private newer = false;
  constructor(private factory: IDBFactory = indexedDB, private name = DB_NAME) {}

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((res, rej) => {
      const r = this.factory.open(this.name, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(BUILDS)) db.createObjectStore(BUILDS);
        if (!db.objectStoreNames.contains(MESHES)) db.createObjectStore(MESHES);
      };
      r.onsuccess = () => {
        const db = r.result;
        // a newer version upgrades the database: let it, and stop writing in the old format
        db.onversionchange = () => { db.close(); this.db = undefined; this.stored = undefined; this.newer = true; };
        res(db);
      };
      r.onerror = () => rej(r.error?.name === 'VersionError' ? this.markNewer() : r.error);
      r.onblocked = () => rej(new Error('Autosave storage is blocked by another Buildroom window'));
    }).catch((e) => { this.db = undefined; throw e; }));
  }

  private markNewer(): Error { this.newer = true; return new Error(NEWER_DATA); }

  private async openCurrent(): Promise<IDBDatabase> {
    if (this.newer) throw new Error(NEWER_DATA);
    return this.open();
  }

  private async storedIds(db: IDBDatabase): Promise<Set<Id>> {
    if (!this.stored) this.stored = new Set((await req(db.transaction(MESHES).objectStore(MESHES).getAllKeys())).map(String));
    return this.stored;
  }

  /**
   * Save the build: new meshes, the manifest, and drop meshes it no longer uses, in one transaction.
   * `mesh(id)` gives the canonical mesh (IndexedDB copies it; nothing is detached).
   */
  async save(saved: SavedBuild, mesh: (id: Id) => Mesh | undefined): Promise<{ wroteMeshes: number }> {
    const db = await this.openCurrent();
    const known = await this.storedIds(db);
    const want = new Set(saved.meshIds);
    const fresh = saved.meshIds.filter((id) => !known.has(id));
    const meshes = fresh.map((id) => {
      const m = mesh(id);
      if (!m) throw new Error('A part\'s mesh is missing');
      return [id, m] as const;
    });
    const tx = db.transaction([BUILDS, MESHES], 'readwrite');
    const ms = tx.objectStore(MESHES);
    for (const [id, m] of meshes) ms.put({ positions: m.positions, indices: m.indices }, id);
    tx.objectStore(BUILDS).put(saved, CURRENT);
    const stale = [...known].filter((id) => !want.has(id));
    for (const id of stale) ms.delete(id);
    try { await done(tx); } catch (e) { this.stored = undefined; throw e; }
    for (const [id] of meshes) known.add(id);
    for (const id of stale) known.delete(id);
    return { wroteMeshes: meshes.length };
  }

  /** The saved build and every mesh it needs that is still stored (by id). Undefined when nothing is saved. */
  async load(): Promise<{ saved: SavedBuild; meshes: Map<Id, Mesh> } | undefined> {
    const db = await this.openCurrent();
    const tx = db.transaction([BUILDS, MESHES]);
    const saved = await req(tx.objectStore(BUILDS).get(CURRENT)) as SavedBuild | undefined;
    if (!saved) return undefined;
    if ((saved.manifest.version ?? 0) > PROJECT_VERSION) throw this.markNewer();
    const meshes = new Map<Id, Mesh>();
    const ms = tx.objectStore(MESHES);
    const ids = [...new Set(saved.meshIds)];
    // every get in flight at once: the transaction stays open while requests are pending
    const got = await Promise.all(ids.map((id) => req(ms.get(id)) as Promise<Mesh | undefined>));
    got.forEach((m, k) => { if (m && m.positions instanceof Float32Array && m.indices instanceof Uint32Array) meshes.set(ids[k], m); });
    return { saved, meshes };
  }

  /** Forget the saved build and every mesh. */
  async clear() {
    const db = await this.openCurrent();
    const tx = db.transaction([BUILDS, MESHES], 'readwrite');
    tx.objectStore(BUILDS).clear(); tx.objectStore(MESHES).clear();
    await done(tx);
    this.stored = new Set();
  }

  close() { void this.db?.then((d) => d.close()); this.db = undefined; this.stored = undefined; }
}
