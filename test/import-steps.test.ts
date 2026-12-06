/** Import steps for the job strip, and Cancel between them. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gzipSync, zipSync } from 'fflate';
import { importAny, ImportCancelled, type ImportStep } from '../src/io/import';
import { stepMessage } from '../src/core/commands/ops/import';

const bytes = (f: string) => new Uint8Array(readFileSync(`test/fixtures/${f}`));
const buf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe('import steps', () => {
  it('reports read then shape, with a fraction that only grows', async () => {
    const seen: ImportStep[] = [];
    await importAny(buf(bytes('Grip.stl')), 'Grip.stl', undefined, 0, (s) => { seen.push(s); });
    expect(seen.map((s) => s.kind)).toEqual(['read', 'shape']);
    for (let i = 1; i < seen.length; i++) expect(seen[i].fraction).toBeGreaterThanOrEqual(seen[i - 1].fraction);
  });

  it('opens archives first and names each entry', async () => {
    const zip = zipSync({ 'a/Grip.stl': bytes('Grip.stl'), 'Clip_A.stl': bytes('Clip_A.stl') });
    const seen: ImportStep[] = [];
    const r = await importAny(buf(zip), 'parts.zip', undefined, 0, (s) => { seen.push(s); });
    expect(r).toHaveLength(2);
    expect(seen[0].kind).toBe('archive');
    expect(new Set(seen.filter((s) => s.kind === 'read').map((s) => s.entry))).toEqual(new Set(['a/Grip.stl', 'Clip_A.stl']));
    for (let i = 1; i < seen.length; i++) expect(seen[i].fraction).toBeGreaterThanOrEqual(seen[i - 1].fraction);
    const gz = await importAny(buf(gzipSync(bytes('Grip.stl'))), 'Grip.stl.gz', undefined, 0, (s) => { seen.push(s); });
    expect(gz[0].parts).toHaveLength(1);
  });

  it('stops when a step throws ImportCancelled, also inside a zip', async () => {
    const stop = (s: ImportStep) => { if (s.kind === 'shape') throw new ImportCancelled(); };
    await expect(importAny(buf(bytes('Grip.stl')), 'Grip.stl', undefined, 0, stop)).rejects.toBeInstanceOf(ImportCancelled);
    const zip = zipSync({ 'Grip.stl': bytes('Grip.stl') });
    await expect(importAny(buf(zip), 'p.zip', undefined, 0, stop)).rejects.toBeInstanceOf(ImportCancelled);
  });

  it('words each step for the job strip', () => {
    expect(stepMessage({ kind: 'read', fraction: 0 }, 'dragon.stl')).toBe('Reading dragon.stl');
    expect(stepMessage({ kind: 'shape', fraction: 0.6, entry: 'a/b.stl' }, 'x.zip')).toBe('Checking the shape of a/b.stl');
    expect(stepMessage({ kind: 'archive', fraction: 0 }, 'x.zip')).toBe('Opening x.zip');
    expect(stepMessage({ kind: 'cad-reader', fraction: 0 }, 'a.step')).toMatch(/CAD reader.*first time only/);
  });
});
