import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene } from '../src/core/model/store';
import { instanceBounds } from '../src/core/model/bounds';
import { meshes } from '../src/geometry/client';
import { compose } from '../src/core/model/mat4';
import { worldNormal } from '../src/core/commands/ops/transform';

beforeEach(resetScene);
const st = () => scene.getState();
const ids = () => Object.keys(st().build.instances);
const box = (id: string) => {
  const i = st().build.instances[id];
  return instanceBounds(meshes.info(st().build.parts[i.partId].meshId), i.transform)!;
};
const size = (id: string) => { const b = box(id); return b.max.map((v, k) => Math.round(v - b.min[k])); };
const centre = (id: string) => { const b = box(id); return [0, 1].map((k) => (b.min[k] + b.max[k]) / 2); };

async function oneBox(at: [number, number, number] = [0, 0, 5]) {
  await run('machine.select', { machineId: 'generic-sls' });
  await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
  await run('debug.addTestBox', { at });
  return ids()[0];
}

describe('rotate by intent', () => {
  it('a typed rotation keeps the copy\'s bottom where it was (it turns about the origin)', async () => {
    const a = await oneBox([0, 0, 0]);
    select([a]);
    const t = compose({ position: [0, 0, 0], rotationDeg: [45, 0, 0], scale: [1, 1, 1] });
    await run('instances.rotate', { transforms: { [a]: Array.from(t) } });
    expect(box(a).min[2]).toBeLessThan(-1); // as typed, it sinks under the plate
    undo();
    await run('instances.rotate', { transforms: { [a]: Array.from(t) }, keepBottom: true });
    expect(box(a).min[2]).toBeCloseTo(0, 3);
  });

  it('turns a copy 90° about each axis in place, keeping its bottom height and centre', async () => {
    const a = await oneBox([20, -10, 5]);
    select([a]);
    const [cx, cy] = centre(a), z = box(a).min[2];
    expect(size(a)).toEqual([40, 30, 20]);
    await run('instances.turn', { axis: 'x', degrees: 90 });
    expect(size(a)).toEqual([40, 20, 30]);
    expect(box(a).min[2]).toBeCloseTo(z, 4);
    expect(centre(a)[0]).toBeCloseTo(cx, 4);
    expect(centre(a)[1]).toBeCloseTo(cy, 4);
    expect(st().historyLabels.at(-1)!.label).toBe('Turn Test box 90° about X');
    await run('instances.turn', { axis: 'z', degrees: -90 });
    expect(size(a)).toEqual([20, 40, 30]);
    await run('instances.turn', { axis: 'y', degrees: 90 });
    expect(size(a)).toEqual([30, 40, 20]);
    // no 1e-17 left over: a quarter turn reads as exact zeros
    expect(Array.from(st().build.instances[a].transform).slice(0, 12).filter((v) => v !== 0 && Math.abs(v) < 1e-6)).toEqual([]);
    undo(); undo(); undo();
    expect(size(a)).toEqual([40, 30, 20]);
  });

  it('lays the clicked face down, for every listed copy whatever its orientation, and skips locked ones', async () => {
    const a = await oneBox();
    await run('instances.duplicate');
    const b = ids()[1];
    await run('instances.move', { transforms: { [b]: Array.from(compose({ position: [100, 0, 0], rotationDeg: [0, 0, 90], scale: [1, 1, 1] })) } });
    select([a, b]);
    // the box's +X face (40 mm along X in part space) goes down: X becomes the height
    await run('instances.layFlat', { ids: [a, b], localNormal: [1, 0, 0] });
    expect(size(a)[2]).toBe(40);
    expect(size(b)[2]).toBe(40);
    for (const id of [a, b]) {
      const n = worldNormal(st().build.instances[id].transform, [1, 0, 0]);
      expect(n.z).toBeCloseTo(-1, 5);
    }
    expect(box(a).min[2]).toBeCloseTo(5, 4);
    undo();
    expect(size(a)).toEqual([40, 30, 20]);
    await run('instances.setLocked', { ids: [a], locked: true });
    select([a, b]);
    await run('instances.layFlat', { ids: [a, b], localNormal: [0, 1, 0] });
    expect(size(a)).toEqual([40, 30, 20]);
    expect(size(b)[2]).toBe(30);
  });

  it('refuses a face without a direction', async () => {
    const a = await oneBox();
    select([a]);
    expect(await run('instances.layFlat', { ids: [a], localNormal: [0, 0, 0] })).toBe(false);
    expect(await run('instances.turn', { axis: 'w', degrees: 90 })).toBe(false);
  });
});
