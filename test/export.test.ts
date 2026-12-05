import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, resetScene } from '../src/core/model/store';
import { meshes } from '../src/geometry/client';
import { build3mf } from '../src/io/adapters/threemf';
import { threeMfBuild, setThreeMfWriter, adaptersFor } from '../src/io/adapters';
import { read3mf } from '../src/io/importers/3mf';

const meshOf = (id: string) => { const b = meshes.buffers(id); return b && { positions: b.positions, indices: b.lods[0] }; };
setThreeMfWriter(async (req) => build3mf(req, meshOf));
beforeEach(resetScene);
const st = () => scene.getState();
const ctx = () => ({ machine: st().machine, signal: new AbortController().signal, progress: () => {}, info: (id: string) => meshes.info(id), issues: [], metrics: [] });

describe('3MF build export', () => {
  it('escapes names', async () => {
    const bytes = build3mf({ parts: [{ name: 'A & <B>', meshId: 'm' }], items: [{ part: 0, transform: [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] }], metadata: { Title: 'x' } }, () => ({ positions: new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1]), indices: new Uint32Array([0,2,1,0,1,3,1,2,3,0,3,2]) }));
    expect(read3mf(bytes.buffer as ArrayBuffer).objects[0].name).toBe('A & <B>');
  });

  it('writes each part once and every copy as a build item, and reads back identically', async () => {
    await run('machine.select', { machineId: 'eos-p396' });
    await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await run('debug.addTestBox', { at: [60, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 3 });
    expect(adaptersFor(st().build, st().machine.outputs).map((a) => a.id)).toContain('3mf-build');
    const [file] = await threeMfBuild.export(st().build, ctx());
    expect(file.fileName).toMatch(/\.3mf$/);
    const model = read3mf(await file.blob.arrayBuffer());
    expect(model.objects).toHaveLength(2);
    expect(model.items).toHaveLength(4);
    const want = Object.values(st().build.instances).map((i) => Array.from(i.transform).map((v) => +v.toFixed(3)).join(',')).sort();
    const got = model.items.map((i) => i.transform.map((v) => +v.toFixed(3)).join(',')).sort();
    expect(got).toEqual(want);
  });
});

describe('job summary', () => {
  it('lists parts with quantities, escapes names and quotes CSV cells', async () => {
    const { jobSummary, jobCsv, partRows } = await import('../src/io/adapters/job-summary');
    await run('machine.select', { machineId: 'eos-p396' });
    await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 4 });
    scene.setState({ build: { ...st().build, parts: { ...st().build.parts, [pid]: { ...st().build.parts[pid], name: 'Box <a>, "v2"' } } } });
    const issues = [{ id: 'x', severity: 'warning' as const, kind: 'spacing', partId: pid, message: 'Too close & tight' }];
    const files = await jobSummary.export(st().build, { ...ctx(), issues, metrics: [{ id: 'height', label: 'Build height', value: 20, unit: 'mm' }] });
    expect(files.map((f) => f.fileName)).toEqual(['build-job.html', 'build-parts.csv']);
    const html = await files[0].blob.text();
    expect(html).toContain('Box &lt;a&gt;, &quot;v2&quot;');
    expect(html).toContain('Too close &amp; tight');
    expect(html).toContain('Build height');
    const csv = jobCsv(partRows(st().build, { ...ctx(), issues }));
    expect(csv.split('\r\n')[1]).toMatch(/^"Box <a>, ""v2""",.*,4,/);
  });
});

