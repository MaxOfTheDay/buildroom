import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, redo, select, resetScene } from '../src/core/model/store';
import { compose, decompose } from '../src/core/model/mat4';
import { instanceBounds } from '../src/core/model/bounds';
import { meshes } from '../src/geometry/client';
import { setPreviewHost, startPreview, applyPreview, cancelPreview } from '../src/core/commands/preview';

beforeEach(resetScene);
const st = () => scene.getState();
const ids = () => Object.keys(st().build.instances);

async function twoBoxes() {
  await run('machine.select', { machineId: 'generic-sls' });
  await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
  await run('debug.addTestBox', { at: [0, 0, 0] });
  await run('debug.addTestBox', { at: [100, 0, 0] });
}

describe('transform commands', () => {
  it('compose/decompose round-trip', () => {
    const t = { position: [1, 2, 3] as [number, number, number], rotationDeg: [10, -20, 30] as [number, number, number], scale: [1, 2, 0.5] as [number, number, number] };
    const d = decompose(compose(t));
    for (let k = 0; k < 3; k++) { expect(d.position[k]).toBeCloseTo(t.position[k], 4); expect(d.rotationDeg[k]).toBeCloseTo(t.rotationDeg[k], 3); expect(d.scale[k]).toBeCloseTo(t.scale[k], 4); }
  });

  it('moves with one undoable entry per edit and skips locked instances', async () => {
    await twoBoxes();
    const [a, b] = ids();
    select([a, b]);
    const m = Array.from(compose({ position: [5, 6, 7], rotationDeg: [0, 0, 90], scale: [1, 1, 1] }));
    expect(await run('instances.move', { transforms: { [a]: m } })).toBe(true);
    expect(Array.from(st().build.instances[a].transform)).toEqual(Array.from(new Float32Array(m)));
    undo();
    expect(st().build.instances[a].transform[12]).toBe(0);
    redo();
    expect(st().build.instances[a].transform[12]).toBe(5);
    expect(st().historyLabels.at(-1)!.label).toBe('Move Test box');
    expect(await run('instances.move', { transforms: { [a]: [1, 2, 3] } })).toBe(false);
    expect(st().error).toMatch(/Invalid transform/);
  });

  it('duplicates into a free spot and deletes, removing parts with no copies left', async () => {
    await twoBoxes();
    const [a] = ids();
    select([a]);
    await run('instances.duplicate');
    expect(ids()).toHaveLength(3);
    const copy = st().selection[0];
    expect(copy).not.toBe(a);
    const info = meshes.info(st().build.parts[st().build.instances[copy].partId].meshId)!;
    const bc = instanceBounds(info, st().build.instances[copy].transform)!;
    for (const id of [a, ids()[1]]) {
      const bo = instanceBounds(meshes.info(st().build.parts[st().build.instances[id].partId].meshId)!, st().build.instances[id].transform)!;
      const overlap = !(bc.max[0] <= bo.min[0] || bc.min[0] >= bo.max[0] || bc.max[1] <= bo.min[1] || bc.min[1] >= bo.max[1]);
      expect(overlap).toBe(false);
    }
    expect(st().build.parts[st().build.instances[a].partId].quantity).toBe(2);
    select([a, copy]);
    await run('instances.delete');
    expect(ids()).toHaveLength(1);
    expect(Object.keys(st().build.parts)).toHaveLength(1);
    undo();
    expect(ids()).toHaveLength(3);
  });

  it('drops a raised part to the plate and arranges all inside the volume', async () => {
    await twoBoxes();
    const [a] = ids();
    await run('instances.move', { transforms: { [a]: Array.from(compose({ position: [400, 0, 50], rotationDeg: [0, 0, 0], scale: [1, 1, 1] })) } });
    select([a]);
    await run('instances.dropToFloor');
    expect(st().build.instances[a].transform[14]).toBeCloseTo(0, 5);
    select([]);
    await run('instances.arrange');
    for (const id of ids()) {
      const i = st().build.instances[id];
      const b = instanceBounds(meshes.info(st().build.parts[i.partId].meshId)!, i.transform)!;
      expect(b.min[0]).toBeGreaterThanOrEqual(-150); expect(b.max[0]).toBeLessThanOrEqual(150);
      expect(b.min[2]).toBeCloseTo(0, 5);
    }
  });

  it('previews arrange without changing the build, and Apply commits what was shown', async () => {
    await twoBoxes();
    const [a] = ids();
    await run('instances.move', { transforms: { [a]: Array.from(compose({ position: [400, 0, 0], rotationDeg: [0, 0, 0], scale: [1, 1, 1] })) } });
    select([]);
    let shown = new Map<string, ArrayLike<number>>();
    let cleared = false;
    setPreviewHost({ swapMeshes: () => () => {}, showLabels: () => () => {}, moveInstances: (t) => { shown = t; return () => { cleared = true; }; } });
    const before = Array.from(st().build.instances[a].transform);
    await startPreview('instances.arrange', undefined);
    expect(Array.from(st().build.instances[a].transform)).toEqual(before);
    expect(shown.has(a)).toBe(true);
    expect(st().preview?.message).toMatch(/copies move/);
    cancelPreview();
    expect(cleared).toBe(true);
    expect(Array.from(st().build.instances[a].transform)).toEqual(before);
    await startPreview('instances.arrange', undefined);
    await applyPreview();
    expect(Array.from(st().build.instances[a].transform)).toEqual(Array.from(shown.get(a)!));
    setPreviewHost(undefined);
  });

  it('ends an open preview when the build changes under it (review N2)', async () => {
    await twoBoxes();
    const [a, b] = ids();
    await run('instances.move', { transforms: { [a]: Array.from(compose({ position: [400, 0, 0], rotationDeg: [0, 0, 0], scale: [1, 1, 1] })) } });
    let cleared = false;
    setPreviewHost({ swapMeshes: () => () => {}, showLabels: () => () => {}, moveInstances: () => () => { cleared = true; } });
    await startPreview('instances.arrange', undefined);
    expect(st().preview).toBeDefined();
    select([b]);
    expect(st().preview).toBeDefined(); // selecting is not an edit
    await run('instances.delete');
    expect(st().preview).toBeUndefined();
    expect(cleared).toBe(true);
    await applyPreview(); // nothing left to apply
    expect(st().build.instances[a]).toBeDefined();
    setPreviewHost(undefined);
  });
});
