import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, resetScene } from '../src/core/model/store';
import { meshes } from '../src/geometry/client';
import { toManifest, fromManifest, writeProject, readProject, isProject } from '../src/io/project';
import { joinChunks } from '../src/io/writers/3mf';
import { read3mf } from '../src/io/importers/3mf';
import { build3mf } from '../src/io/adapters/threemf';

beforeEach(resetScene);
const st = () => scene.getState();
const meshOf = (id: string) => { const b = meshes.buffers(id)!; return { positions: b.positions, indices: b.lods[0] }; };

async function sampleBuild() {
  await run('machine.select', { machineId: 'generic-sls' });
  await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
  await run('debug.addTestBox', { at: [0, 0, 0] });
  await run('debug.addTestBox', { at: [60, 0, 0] });
  expect(st().build.machineOverrides.buildVolume).toEqual({ x: 300, y: 300, z: 300 });
  const pid = Object.keys(st().build.parts)[0];
  await run('parts.setQuantity', { partId: pid, quantity: 3 });
  await run('build.rename', { name: 'Tray A & B' });
  // a lock and a label, set straight on the model (the label command needs the worker)
  const [first] = Object.keys(st().build.instances);
  const b = st().build;
  scene.setState({ build: { ...b, instances: { ...b.instances, [first]: { ...b.instances[first], locked: true, labels: [{ text: 'A-01', placement: { point: [1, 2, 3], normal: [0, 0, 1], height: 5, depth: 0.6 } }, { text: 'Tray', placement: { point: [1, -2, 3], normal: [0, -1, 0], height: 4, depth: 0.5, raised: true } }] } } } });
  return st().build;
}

describe('project file', () => {
  it('reads a version 1 copy\'s one label as a list of one', async () => {
    const build = await sampleBuild();
    const { manifest, meshIds } = toManifest(build);
    const [first, ...rest] = manifest.build.instances;
    const { labels, ...old } = first;
    const v1 = { ...manifest, version: 1, meshes: [], build: { ...manifest.build, instances: [{ ...old, label: labels![0] }, ...rest] } };
    const back = fromManifest(v1, meshIds);
    expect(back.instances[first.id].labels).toEqual([labels![0]]);
    expect('label' in back.instances[first.id]).toBe(false);
  });

  it('round-trips the whole build and its meshes exactly', async () => {
    const build = await sampleBuild();
    const { manifest, meshIds } = toManifest(build);
    const bytes = joinChunks(writeProject(manifest, meshIds.map(meshOf)));
    expect(isProject(bytes)).toBe(true);
    const r = readProject(bytes)!;
    expect(r.meshes).toHaveLength(meshIds.length);
    r.meshes.forEach((m, k) => {
      expect(Array.from(m.positions)).toEqual(Array.from(meshOf(meshIds[k]).positions));
      expect(Array.from(m.indices)).toEqual(Array.from(meshOf(meshIds[k]).indices));
    });
    const back = fromManifest(r.manifest, meshIds);
    expect(back.name).toBe('Tray A & B');
    expect(back.machineId).toBe(build.machineId);
    expect(back.machineOverrides).toEqual(build.machineOverrides);
    expect(Object.keys(back.instances).sort()).toEqual(Object.keys(build.instances).sort());
    for (const [id, i] of Object.entries(build.instances)) {
      expect(Array.from(back.instances[id].transform)).toEqual(Array.from(i.transform));
      expect(back.instances[id].transform).toBeInstanceOf(Float32Array);
      expect(back.instances[id].locked).toBe(i.locked);
      expect(back.instances[id].labels).toEqual(i.labels);
    }
    for (const [id, p] of Object.entries(build.parts)) expect(back.parts[id]).toEqual(p);
  });

  it('is a plain 3MF for other tools: every part once, every copy as an item', async () => {
    const build = await sampleBuild();
    const { manifest, meshIds } = toManifest(build);
    const model = read3mf(joinChunks(writeProject(manifest, meshIds.map(meshOf))).buffer as ArrayBuffer);
    expect(model.objects).toHaveLength(2);
    expect(model.items).toHaveLength(4);
  });

  it('tells a plain 3MF apart and refuses newer or damaged files', async () => {
    const build = await sampleBuild();
    const plain = build3mf({ parts: [{ name: 'x', meshId: 'm' }], items: [{ part: 0, transform: Array.from(Object.values(build.instances)[0].transform) }], metadata: {} }, () => meshOf(Object.values(build.parts)[0].meshId));
    expect(isProject(plain)).toBe(false);
    expect(readProject(plain)).toBeUndefined();
    expect(isProject(new Uint8Array([1, 2, 3]))).toBe(false);
    const { manifest, meshIds } = toManifest(build);
    const newer = joinChunks(writeProject({ ...manifest, version: 99 }, meshIds.map(meshOf)));
    expect(() => readProject(newer)).toThrow(/newer version/);
    const bad = { ...manifest, build: { ...manifest.build, parts: manifest.build.parts.map((p) => ({ ...p, mesh: 7 })) } };
    const r = readProject(joinChunks(writeProject(manifest, meshIds.map(meshOf))))!;
    expect(() => fromManifest({ ...r.manifest, build: bad.build }, meshIds)).toThrow(/missing mesh/);
  });
});

describe('build.open', () => {
  it('replaces the build in one undoable step and keeps meshes, locks and labels', async () => {
    const { setProjectReader } = await import('../src/core/commands/ops/open');
    let n = 0;
    setProjectReader(async (file) => {
      const r = readProject(new Uint8Array(await file.arrayBuffer()));
      if (!r) return undefined;
      const ids = r.meshes.map((m) => { const id = `mesh_open${n++}`; meshes.addMesh(id, m); return id; });
      return { manifest: r.manifest, meshIds: ids, analyses: ids.map(() => undefined) };
    });
    const saved = await sampleBuild();
    const { manifest, meshIds } = toManifest(saved);
    const file = new File([joinChunks(writeProject({ ...manifest, build: { ...manifest.build, settings: undefined }, settings: { minWall: 1.1 } }, meshIds.map(meshOf))) as BlobPart], 'Tray.buildroom.3mf');

    // a different build is open when the file comes in
    resetScene();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const before = st().build;
    expect(await run('build.open', { file })).toBe(true);
    const b = st().build;
    expect(b.name).toBe('Tray A & B');
    expect(Object.keys(b.instances).sort()).toEqual(Object.keys(saved.instances).sort());
    expect(Object.values(b.instances).filter((i) => i.locked && i.labels?.[0].text === 'A-01' && i.labels[1].text === 'Tray')).toHaveLength(1);
    for (const p of Object.values(b.parts)) expect(meshes.info(p.meshId)).toBeDefined();
    expect(st().machine.id).toBe('generic-sls');
    // a file from before settings moved into the build kept them beside it: still read
    expect(b.settings).toMatchObject({ minWall: 1.1, spacing: 3 });
    expect(st().result?.text).toMatch(/^Open Tray A & B \(4 copies\)/);

    const { undo } = await import('../src/core/model/store');
    undo();
    expect(st().build).toEqual(before);

    const plain = new File([new Uint8Array([0x50, 0x4b, 3, 4])], 'x.3mf');
    expect(await run('build.open', { file: plain })).toBe(false);
  });
});
