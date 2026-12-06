import { describe, expect, it } from 'vitest';
import { engrave, engraveAll, findLabelPoint, labelMesh, labelSolid, suggestLabelSpot, textStrokes, textWidth } from '../src/geometry/label';
import { manifold } from '../src/geometry/cut';
import { boxMesh } from '../src/geometry/client';
import { analyzeMesh } from '../src/geometry/analysis';
import { bounds } from '../src/geometry/mesh';

const vol = (m: { positions: Float32Array; indices: Uint32Array }) => analyzeMesh(m).volume;

describe('labels', () => {
  it('draws known characters and skips unknown ones', () => {
    // Hershey Simplex: A is three straight strokes; lower case and signs are drawn, accented letters are not
    expect(textStrokes('A').length).toBe(3);
    expect(textStrokes('aé').length).toBe(textStrokes('a').length);
    expect(textStrokes('a?').length).toBeGreaterThan(textStrokes('a').length);
    expect(textWidth('AB', 5)).toBeCloseTo((18 + 21) / 21 * 5, 6);
    // capitals span exactly the text height, centred
    const ys = textStrokes('H').flatMap(([, y0, , y1]) => [y0, y1]);
    expect(Math.min(...ys)).toBeCloseTo(-0.5, 9); expect(Math.max(...ys)).toBeCloseTo(0.5, 9);
  });

  it('finds the top face and engraves into it, staying closed', async () => {
    const box = boxMesh(60, 30, 10);
    const at = findLabelPoint(box, '+z')!;
    expect(at.point[2]).toBeCloseTo(10, 4);
    const spec = { text: 'A12', ...at, height: 6, depth: 0.6 };
    const engraved = await engrave(box, spec);
    const a = analyzeMesh(engraved);
    expect(a.watertight).toBe(true);
    expect(vol(box) - a.volume).toBeGreaterThan(5);           // material removed
    expect(bounds(engraved).max[2]).toBeCloseTo(10, 4);      // nothing added above the face
    const shown = (await labelMesh(box, spec))!;
    const sb = bounds(shown);
    expect(sb.min[2]).toBeGreaterThan(9.3);
    expect(sb.max[2]).toBeLessThan(10.2);
  });

  it('raises an embossed label on top of the face, staying one closed solid', async () => {
    const box = boxMesh(60, 30, 10);
    const at = findLabelPoint(box, '+z')!;
    const spec = { text: 'A12', ...at, height: 6, depth: 0.6, raised: true };
    const out = await engrave(box, spec);
    const a = analyzeMesh(out);
    expect(a.watertight).toBe(true);
    expect(a.volume - vol(box)).toBeGreaterThan(5);           // material added
    expect(bounds(out).max[2]).toBeCloseTo(10.6, 3);         // as high as asked
    expect((await labelMesh(box, spec)) && bounds((await labelMesh(box, spec))!).max[2]).toBeCloseTo(10.6, 3);
  });

  it('says when a label may not read in powder', async () => {
    const { readability } = await import('../src/geometry/label-font');
    expect(readability(5, 0.5)).toBeUndefined();
    expect(readability(1.5, 0.5)).toMatch(/2 mm/);
    expect(readability(5, 0.2)).toMatch(/fill with powder/);
    expect(readability(5, 0.2, true)).toMatch(/Raised/);
    expect(readability(4, 2)).toMatch(/grooves/);
    expect(readability(4, 2, true)).toBeUndefined();
  });

  it('labels side faces upright', async () => {
    const box = boxMesh(60, 30, 20);
    const at = findLabelPoint(box, '-y')!;
    expect(at.point[1]).toBeCloseTo(-15, 4);
    const sb = bounds((await labelMesh(box, { text: 'H', ...at, height: 8, depth: 0.5 }))!);
    expect(sb.max[2] - sb.min[2]).toBeGreaterThan(7);        // text runs up Z
    expect(sb.max[1] - sb.min[1]).toBeLessThan(1);           // and is thin across the face
  });
});

/** A cone frustum (radius 30 → 10 over 40 mm, 96 sides) as a mesh: a curved, sloped surface like the tree's tiers. */
async function cone() {
  const { Manifold } = await manifold();
  const m = Manifold.cylinder(40, 30, 10, 96);
  const g = m.getMesh();
  m.delete();
  return { positions: Float32Array.from(g.vertProperties), indices: Uint32Array.from(g.triVerts) };
}

describe('labels on curved, sloped surfaces', () => {
  it('engraves every letter to its depth on a cone (the old flat slab lost a third)', async () => {
    const mesh = await cone();
    // the slope at mid height, facing −y and up
    const at = { point: [0, -20, 20] as [number, number, number], normal: [0, -0.894, 0.447] as [number, number, number] };
    const spec = { text: 'TREE-01', ...at, height: 5, depth: 0.5 };
    const planned = (await labelSolid(mesh, spec, 0))!;
    const want = planned.volume();
    planned.delete();
    const out = await engrave(mesh, spec);
    const a = analyzeMesh(out);
    expect(a.watertight).toBe(true);
    expect((vol(mesh) - a.volume) / want).toBeGreaterThan(0.97);
    expect((vol(mesh) - a.volume) / want).toBeLessThan(1.03);
    // the shown label lies on the surface: no point more than a hair outside the cone
    const shown = (await labelMesh(mesh, spec))!;
    for (let k = 0; k < shown.positions.length; k += 3) {
      const z = shown.positions[k + 2], r = 30 - (20 * z) / 40;
      expect(Math.hypot(shown.positions[k], shown.positions[k + 1])).toBeLessThan(r + 0.15);
    }
  });

  it('keeps labels on flat faces exactly as before', async () => {
    const box = boxMesh(60, 30, 10);
    const spec = { text: 'AB', ...findLabelPoint(box, '+z')!, height: 6, depth: 0.6 };
    const flat = await engrave(box, { ...spec, flat: true }), wrapped = await engrave(box, spec);
    expect(vol(wrapped)).toBeCloseTo(vol(flat), 1);
  });

  it('suggests a spot facing the eye', async () => {
    const mesh = await cone();
    const s = suggestLabelSpot(mesh, [0, 1, 0], '01', 5)!; // looking along +y: the −y side faces the eye
    expect(s.normal[1]).toBeLessThan(-0.5);
  });

  it('keeps a new label clear of the copy\'s other labels', () => {
    const box = boxMesh(80, 60, 10);
    const first = suggestLabelSpot(box, [0, 0, -1], 'A01', 5)!; // looking down: the top
    const second = suggestLabelSpot(box, [0, 0, -1], 'TRAY', 5, [{ point: first.point, r: Math.hypot(textWidth('A01', 5), 5) / 2 }])!;
    const apart = Math.hypot(...first.point.map((x, k) => x - second.point[k]));
    expect(apart).toBeGreaterThan((Math.hypot(textWidth('A01', 5), 5) + Math.hypot(textWidth('TRAY', 5), 5)) / 2);
    expect(second.normal[2]).toBeGreaterThan(0.9); // still on the top, beside the first
  });

  it('engraves several labels into one part, each where it was placed', async () => {
    const box = boxMesh(60, 30, 10);
    const top = { text: 'A1', ...findLabelPoint(box, '+z')!, height: 5, depth: 0.5 };
    const front = { text: 'B2', ...findLabelPoint(box, '-y')!, height: 5, depth: 0.5 };
    const raised = { text: 'C', ...findLabelPoint(box, '+x')!, height: 5, depth: 0.5, raised: true };
    const one = vol(box) - vol(await engrave(box, top)), two = vol(box) - vol(await engrave(box, front)), up = vol(await engrave(box, raised)) - vol(box);
    const all = await engraveAll(box, [top, front, raised]);
    expect(analyzeMesh(all).watertight).toBe(true);
    expect(vol(box) - vol(all)).toBeCloseTo(one + two - up, 1);
  });
});

describe('label command', () => {
  it('numbers the selected copies, keeps labels as data and exports them engraved', async () => {
    await import('../src/core/commands');
    const { scene, run, undo, select, resetScene } = await import('../src/core/model/store');
    const { setLabelPlacer, labelText } = await import('../src/core/commands/ops/label');
    const { meshes } = await import('../src/geometry/client');
    const { threeMfRequest } = await import('../src/io/adapters');
    expect(labelText('A-{nnn}', 7)).toBe('A-007');
    expect(labelText('{part}-{n}-{date}', 3, 'Knob v2.1', '261206')).toBe('Knob-v2.1-3-261206');
    setLabelPlacer(async (meshId, face) => { const b = meshes.buffers(meshId)!; return findLabelPoint({ positions: b.positions, indices: b.lods[0] }, face); });
    resetScene();
    const st = () => scene.getState();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 3 });
    select(Object.keys(st().build.instances));
    expect(await run('instances.label', { ids: st().selection, text: 'J{nn}', face: '+z', height: 4, depth: 0.5 })).toBe(true);
    // numbered as the plate reads: front row first, left to right
    const byPlace = Object.values(st().build.instances).sort((a, b) => a.transform[13] - b.transform[13] || a.transform[12] - b.transform[12]);
    expect(byPlace.map((i) => i.labels?.[0].text)).toEqual(['J01', 'J02', 'J03']);
    const req = threeMfRequest(st().build, { machine: st().machine }, 't');
    expect(req.items.every((i) => i.labels?.[0].depth === 0.5)).toBe(true);
    // a second label is added beside the first; removing one keeps the other
    const ids = st().selection;
    expect(await run('instances.label', { ids, text: '{part}', slot: 1, face: '-y', faceSpace: 'build', height: 4, depth: 0.5 })).toBe(true);
    expect(Object.values(st().build.instances).every((i) => i.labels?.length === 2 && i.labels[1].side === '-y')).toBe(true);
    expect(threeMfRequest(st().build, { machine: st().machine }, 't').items.every((i) => i.labels?.length === 2)).toBe(true);
    expect(await run('instances.label', { ids, text: 'K{n}', slot: 0, face: '+z', height: 4, depth: 0.5 })).toBe(true);
    const now = byPlace.map((i) => st().build.instances[i.id].labels!);
    expect(now.map((l) => l[0].text)).toEqual(['K1', 'K2', 'K3']); // the first label changed, the second kept
    expect(new Set(now.map((l) => l[1].side))).toEqual(new Set(['-y']));
    expect(await run('instances.label', { ids, text: '', slot: 0, face: '+z', height: 4, depth: 0.5 })).toBe(true);
    expect(Object.values(st().build.instances).every((i) => i.labels?.length === 1 && i.labels[0].side === '-y')).toBe(true);
    expect(await run('instances.label', { ids, text: '', face: '+z', height: 4, depth: 0.5 })).toBe(true); // no slot: all
    expect(Object.values(st().build.instances).every((i) => !i.labels)).toBe(true);
    undo(); undo(); undo(); undo();
    expect(Object.values(st().build.instances).every((i) => i.labels?.length === 1)).toBe(true);
    undo();
    expect(Object.values(st().build.instances).every((i) => !i.labels)).toBe(true);
  });

  it('puts the label at a clicked spot on copies of that part', async () => {
    const { scene, run, select } = await import('../src/core/model/store');
    const st = () => scene.getState();
    const pid = Object.keys(st().build.parts)[0];
    select(Object.keys(st().build.instances));
    const at = { partId: pid, point: [3, -5, 2] as [number, number, number], normal: [0, -1, 0] as [number, number, number] };
    expect(await run('instances.label', { ids: st().selection, text: 'S', face: '+z', height: 4, depth: 0.5, at })).toBe(true);
    for (const i of Object.values(st().build.instances)) {
      expect(i.labels?.[0].placement.point).toEqual([3, -5, 2]);
      expect(i.labels?.[0].placement.normal).toEqual([0, -1, 0]);
    }
    // a spot on another part is ignored: the side is used
    expect(await run('instances.label', { ids: st().selection, text: 'S', face: '+z', height: 4, depth: 0.5, at: { ...at, partId: 'other' } })).toBe(true);
    expect(Object.values(st().build.instances).every((i) => i.labels![0].placement.normal[2] > 0.9)).toBe(true);
  });
});
