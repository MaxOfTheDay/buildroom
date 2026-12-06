import { describe, expect, it } from 'vitest';
import { engrave, findLabelPoint, labelMesh, textStrokes, textWidth } from '../src/geometry/label';
import { boxMesh } from '../src/geometry/client';
import { analyzeMesh } from '../src/geometry/analysis';
import { bounds } from '../src/geometry/mesh';

const vol = (m: { positions: Float32Array; indices: Uint32Array }) => analyzeMesh(m).volume;

describe('labels', () => {
  it('draws known characters and skips unknown ones', () => {
    expect(textStrokes('A1').length).toBe(8 + 2);
    expect(textStrokes('a?').length).toBe(8);
    expect(textWidth('AB', 5)).toBeCloseTo((2 * 0.85 - 0.25) * 5, 6);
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
    const shown = (await labelMesh(spec))!;
    const sb = bounds(shown);
    expect(sb.min[2]).toBeGreaterThan(9.3);
    expect(sb.max[2]).toBeLessThan(10.2);
  });

  it('labels side faces upright', async () => {
    const box = boxMesh(60, 30, 20);
    const at = findLabelPoint(box, '-y')!;
    expect(at.point[1]).toBeCloseTo(-15, 4);
    const sb = bounds((await labelMesh({ text: 'H', ...at, height: 8, depth: 0.5 }))!);
    expect(sb.max[2] - sb.min[2]).toBeGreaterThan(7);        // text runs up Z
    expect(sb.max[1] - sb.min[1]).toBeLessThan(1);           // and is thin across the face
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
    expect(labelText('{part}-{n}-{date}', 3, 'Knob v2.1', '261206')).toBe('KNOB-V21-3-261206');
    setLabelPlacer(async (meshId, face) => { const b = meshes.buffers(meshId)!; return findLabelPoint({ positions: b.positions, indices: b.lods[0] }, face); });
    resetScene();
    const st = () => scene.getState();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 3 });
    select(Object.keys(st().build.instances));
    expect(await run('instances.label', { ids: st().selection, text: 'J{nn}', face: '+z', height: 4, depth: 0.5 })).toBe(true);
    const texts = Object.values(st().build.instances).map((i) => i.label?.text);
    expect(texts).toEqual(['J01', 'J02', 'J03']);
    const req = threeMfRequest(st().build, { machine: st().machine }, 't');
    expect(req.items.every((i) => i.label && i.label.depth === 0.5)).toBe(true);
    undo();
    expect(Object.values(st().build.instances).every((i) => !i.label)).toBe(true);
  });

  it('puts the label at a clicked spot on copies of that part', async () => {
    const { scene, run, select } = await import('../src/core/model/store');
    const st = () => scene.getState();
    const pid = Object.keys(st().build.parts)[0];
    select(Object.keys(st().build.instances));
    const at = { partId: pid, point: [3, -5, 2] as [number, number, number], normal: [0, -1, 0] as [number, number, number] };
    expect(await run('instances.label', { ids: st().selection, text: 'S', face: '+z', height: 4, depth: 0.5, at })).toBe(true);
    for (const i of Object.values(st().build.instances)) {
      expect(i.label?.placement.point).toEqual([3, -5, 2]);
      expect(i.label?.placement.normal).toEqual([0, -1, 0]);
    }
    // a spot on another part is ignored: the side is used
    expect(await run('instances.label', { ids: st().selection, text: 'S', face: '+z', height: 4, depth: 0.5, at: { ...at, partId: 'other' } })).toBe(true);
    expect(Object.values(st().build.instances).every((i) => i.label!.placement.normal[2] > 0.9)).toBe(true);
  });
});
