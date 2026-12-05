import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, redo, select, resetScene } from '../src/core/model/store';
import { setScaler } from '../src/core/commands/ops/scale';
import { fileUnits } from '../src/core/commands/ops/units';
import { meshIssues } from '../src/core/issues/mesh-issues';
import { meshes } from '../src/geometry/client';

let seq = 0;
setScaler(async (meshId, f) => {
  const b = meshes.buffers(meshId)!;
  const p = b.positions.slice();
  for (let k = 0; k < p.length; k += 3) { p[k] *= f[0]; p[k + 1] *= f[1]; p[k + 2] *= f[2]; }
  const id = `mesh_units_${seq++}`;
  meshes.add(id, p, [b.lods[0]]);
  return { meshId: id };
});
beforeEach(resetScene);
const st = () => scene.getState();
const width = () => { const b = meshes.info(st().build.parts[pid()].meshId)!.bounds; return +(b.max[0] - b.min[0]).toFixed(4); };
const pid = () => Object.keys(st().build.parts)[0];

/** A test box made into a part from a file without units, read as millimetres. */
async function unitless() {
  await run('debug.addTestBox', { at: [0, 0, 0] });
  scene.setState({ build: { ...st().build, parts: { [pid()]: { ...st().build.parts[pid()], unitsDetected: 'unknown' as const, unitsAssumed: 'mm' as const } } } });
  select(Object.keys(st().build.instances));
}

describe('file units', () => {
  it('rescales once from the units it is read in, never compounding; undo and redo', async () => {
    await unitless();
    const w0 = width();
    expect(fileUnits(st().build.parts[pid()])).toBe('mm');
    expect(await run('parts.setUnits', { partIds: [pid()], units: 'in' })).toBe(true);
    expect(width()).toBeCloseTo(w0 * 25.4, 3);
    expect(st().build.parts[pid()].unitsRead).toBe('in');
    // choosing inches again changes nothing; cm is measured from inches, not from the last size
    await run('parts.setUnits', { partIds: [pid()], units: 'in' });
    expect(width()).toBeCloseTo(w0 * 25.4, 3);
    await run('parts.setUnits', { partIds: [pid()], units: 'cm' });
    expect(width()).toBeCloseTo(w0 * 10, 3);
    await run('parts.setUnits', { partIds: [pid()], units: 'mm' });
    expect(width()).toBeCloseTo(w0, 3);
    expect(fileUnits(st().build.parts[pid()])).toBe('mm');
    undo(); undo(); undo();
    expect(width()).toBeCloseTo(w0, 3);
    expect(st().build.parts[pid()].unitsRead).toBeUndefined();
    redo();
    expect(width()).toBeCloseTo(w0 * 25.4, 3);
  });

  it('a file read as inches at import goes back to mm by its own factor', async () => {
    await unitless();
    scene.setState({ build: { ...st().build, parts: { [pid()]: { ...st().build.parts[pid()], unitsAssumed: 'in' as const } } } });
    const w0 = width();
    await run('parts.setUnits', { partIds: [pid()], units: 'mm' });
    expect(width()).toBeCloseTo(w0 / 25.4, 3);
  });

  it('only files without units have file units', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    expect(fileUnits(st().build.parts[pid()])).toBeUndefined();
    select(Object.keys(st().build.instances));
    const mesh = st().build.parts[pid()].meshId;
    await run('parts.setUnits', { partIds: [pid()], units: 'in' });
    expect(st().build.parts[pid()].meshId).toBe(mesh);
  });

  it('a tiny unitless part asks for its units until they are chosen, even when mm is chosen', async () => {
    await unitless();
    const tiny = (s = 0.05) => meshIssues(st().build, () => undefined, () => ({ bounds: { min: [0, 0, 0], max: [s, s, s] } }) as never);
    expect(tiny().map((i) => [i.kind, i.fixCommandId])).toEqual([['units', 'parts.setUnits']]);
    await run('parts.setUnits', { partIds: [pid()], units: 'mm' });
    expect(tiny()).toEqual([]);
  });
});
