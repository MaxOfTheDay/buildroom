import { beforeEach, describe, expect, it } from 'vitest';
import '../src/core/commands';
import { resetScene, run, scene } from '../src/core/model/store';
import { placementTarget, repairTarget, repairIssues, unitsTarget } from '../src/core/issues/fix-target';
import { partNames } from '../src/core/model/diff';
import type { Issue } from '../src/core/model/types';

beforeEach(resetScene);
const box = async (n = 1) => { for (let k = 0; k < n; k++) await run('debug.addTestBox', { at: [k * 40, 0, 0] }); };
const parts = () => Object.values(scene.getState().build.parts);
const rename = (id: string, name: string) => scene.setState((s) => ({ build: { ...s.build, parts: { ...s.build.parts, [id]: { ...s.build.parts[id], name } } } }));
const issue = (id: string, kind: string, partId: string, detail: string, severity: Issue['severity'] = 'error'): Issue =>
  ({ id, severity, kind, partId, title: kind, detail, fixCommandId: 'parts.repair' });

describe('fix targets (docs/design-system.md, "Fix buttons")', () => {
  it('names one part, counts several, and lists what each gets', async () => {
    await box(2);
    const [a, b] = parts();
    rename(a.id, 'Cracked_bauble'); rename(b.id, 'Star');
    await run('parts.setQuantity', { partId: a.id, quantity: 3 });
    const build = scene.getState().build;
    const one = repairTarget(build, [issue('1', 'open-edges', a.id, '8 edges · 1 hole')])!;
    expect(one.label).toBe('Repair Cracked bauble');
    expect(one.instanceIds).toHaveLength(3);
    expect(one.lines).toEqual([{ partId: a.id, name: 'Cracked bauble', copies: 3, what: 'close open edges (8 edges · 1 hole)' }]);
    const two = repairTarget(build, [issue('1', 'open-edges', a.id, '8 edges'), issue('2', 'flipped-normals', b.id, '20 triangles'), issue('3', 'degenerate', b.id, '4 triangles', 'warning')])!;
    expect(two.label).toBe('Repair 2 parts');
    expect(two.instanceIds).toHaveLength(4);
    expect(two.lines[1].what).toBe('turn inside-out faces (20 triangles), remove empty triangles (4 triangles)');
  });

  it('leaves out issues Repair does not fix, and warnings for the next step', async () => {
    await box(2);
    const [a, b] = parts();
    const build = scene.getState().build;
    const xs = [issue('1', 'open-edges', a.id, ''), { ...issue('2', 'non-manifold', b.id, ''), fixCommandId: undefined }, issue('3', 'degenerate', b.id, '', 'warning')];
    expect(repairTarget(build, xs)!.partIds).toEqual([a.id, b.id]);
    expect(repairIssues(xs, true).map((i) => i.id)).toEqual(['1']);
    expect(repairTarget(build, [])).toBeUndefined();
  });

  it('names the part whose units it asks for', async () => {
    await box();
    const [a] = parts();
    rename(a.id, 'Bell in inches');
    expect(unitsTarget(scene.getState().build, a.id, '2.05 mm across')!.label).toBe('Set units of "Bell in inches"');
  });

  it('writes part names for toasts and history', async () => {
    await box(4);
    const ps = parts();
    ['Bauble', 'Star', 'Bell', 'Tree'].forEach((n, k) => rename(ps[k].id, n));
    await run('parts.setQuantity', { partId: ps[0].id, quantity: 3 });
    const b = scene.getState().build;
    expect(partNames(b, [ps[0].id])).toBe('Bauble (3 copies)');
    expect(partNames(b, [ps[0].id, ps[1].id])).toBe('Bauble (3 copies) and Star');
    expect(partNames(b, [ps[1].id, ps[2].id, ps[3].id])).toBe('Star, Bell and Tree');
    expect(partNames(b, ps.map((p) => p.id))).toBe('Bauble (3 copies), Star and 2 more parts');
  });

  it('moves only the copies placement issues name, never the rest of the build', async () => {
    await box(4);
    const ps = parts();
    ['Tree', 'Hook', 'Star', 'Flake'].forEach((n, k) => rename(ps[k].id, n));
    const ids = Object.keys(scene.getState().build.instances);
    const [tree, hook, star, flake] = ids;
    const b = () => scene.getState().build;
    const overlap: Issue = { id: 'o', severity: 'error', kind: 'collision', title: 'Overlap', instanceId: tree, partId: ps[0].id, others: [hook], fixCommandId: 'build.autoNest' };
    const below: Issue = { id: 'b', severity: 'error', kind: 'out-of-volume', title: 'Outside build volume', instanceId: star, partId: ps[2].id, fixCommandId: 'instances.dropToFloor' };
    const beside: Issue = { id: 's', severity: 'error', kind: 'out-of-volume', title: 'Outside build volume', instanceId: flake, partId: ps[3].id, fixCommandId: 'build.autoNest' };
    const apart = placementTarget(b(), [overlap])!;
    expect(apart).toMatchObject({ commandId: 'build.autoNest', label: 'Nest 2 copies apart', verb: 'Nest apart', instanceIds: [tree, hook] });
    expect(apart.lines.map((l) => `${l.name}: ${l.what}`)).toEqual(['Tree: move clear of Hook', 'Hook: move clear of Tree']);
    expect(placementTarget(b(), [below])).toMatchObject({ commandId: 'instances.dropCopies', label: 'Drop Star to plate', instanceIds: [star] });
    expect(placementTarget(b(), [beside])).toMatchObject({ commandId: 'build.autoNest', label: 'Nest Flake inside', instanceIds: [flake] });
    // a mix of causes: one nest of just those copies, each line saying what its copy gets
    const mixed = placementTarget(b(), [below, beside])!;
    expect(mixed).toMatchObject({ label: 'Nest 2 copies inside', instanceIds: [star, flake] });
    expect(placementTarget(b(), [overlap, beside])!.label).toBe('Fix 3 copies');
    // locked copies stay where they are; nothing free, no fix
    scene.setState((s) => ({ build: { ...s.build, instances: { ...s.build.instances, [hook]: { ...s.build.instances[hook], locked: true }, [tree]: { ...s.build.instances[tree], locked: true } } } }));
    expect(placementTarget(b(), [overlap])).toBeUndefined();
  });
});
