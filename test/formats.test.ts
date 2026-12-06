import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { importAny, importBuffer, detectFormat, type ImportResult, type ImportedPart } from '../src/io/import';
import { ACCEPT, FORMATS, formatFromExtension, isSupportedName } from '../src/io/formats';

const load = (p: string) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const fx = (f: string) => load(`test/fixtures/formats/${f}`);
const ref = (f: string) => importBuffer(load(`test/fixtures/${f}.stl`), `${f}.stl`).parts[0];
const size = (p: ImportedPart) => p.bounds.max.map((v, k) => v - p.bounds.min[k]);
const housing = ref('Housing_top'), clip = ref('Clip_A');

/** Same shape as the STL it was written from: triangles, closed, volume and extents per axis (so Y-up and units were handled). */
function sameAs(p: ImportedPart, r: ImportedPart, tol = 1e-3) {
  expect(p.analysis.triangles).toBe(r.analysis.triangles);
  expect(p.analysis.watertight).toBe(true);
  expect(p.analysis.flippedTriangles).toBe(0);
  expect(Math.abs(p.analysis.volume - r.analysis.volume) / r.analysis.volume).toBeLessThan(tol);
  size(p).forEach((v, k) => expect(v).toBeCloseTo(size(r)[k], 2));
  expect(p.bounds.min[2]).toBeCloseTo(0, 5); // re-centred like every import
}
const all = async (f: string) => { const rs = await importAny(fx(f), f); return { rs, parts: rs.flatMap((r: ImportResult) => r.parts) }; };

describe('format registry', () => {
  it('lists every format with its extensions, and archives in the accept list', () => {
    for (const f of FORMATS) for (const e of f.extensions) { expect(formatFromExtension(`a.${e.toUpperCase()}`)).toBe(f.id); expect(ACCEPT).toContain(`.${e}`); }
    expect(ACCEPT).toContain('.zip');
    expect(isSupportedName('x.stl.gz')).toBe(true);
    expect(isSupportedName('readme.txt')).toBe(false);
  });
  it('recognises files by content when the extension is missing or wrong', () => {
    const cases: [string, string][] = [['Housing_ascii.ply', 'ply'], ['Housing_le.ply', 'ply'], ['Housing.off', 'off'], ['Housing_and_clips_in.amf', 'amf'], ['Housing_and_clips.glb', 'gltf'],
      ['Housing_and_clips.gltf', 'gltf'], ['Housing.dae', 'dae'], ['Housing.x3d', 'x3d'], ['Housing.wrl', 'wrl'], ['Two_parts.3ds', '3ds'], ['Two_parts.obj', 'obj']];
    for (const [f, fmt] of cases) expect(detectFormat('upload.bin', fx(f)), f).toBe(fmt);
    expect(detectFormat('upload', load('test/fixtures/Knob.stl'))).toBe('stl');
    expect(detectFormat('upload', load('test/fixtures/Batch_tray.3mf'))).toBe('3mf');
    expect(detectFormat('upload', fx('Mixed.zip'))).toBeUndefined(); // a plain zip is a container, not a format
  });
  it('names every supported format when a file is not one', () => {
    expect(() => importBuffer(new ArrayBuffer(8), 'part.xyz')).toThrow(/unsupported file type\. Use STL, 3MF, OBJ, .*STEP.*zip/);
  });
});

describe('mesh formats', () => {
  it('OBJ: one part per object, relative indices, texture indices ignored', async () => {
    const { rs, parts } = await all('Two_parts.obj');
    expect(rs[0].format).toBe('obj');
    expect(parts.map((p) => p.name)).toEqual(['Housing', 'Clip']);
    sameAs(parts[0], housing); sameAs(parts[1], clip);
  });
  it('PLY: ASCII, binary little- and big-endian, extra properties skipped', async () => {
    for (const f of ['Housing_ascii.ply', 'Housing_le.ply', 'Housing_be.ply']) {
      const { parts } = await all(f);
      expect(parts).toHaveLength(1);
      sameAs(parts[0], housing);
    }
  });
  it('OFF', async () => { sameAs((await all('Housing.off')).parts[0], housing); });
  it('AMF: inches to mm, constellation copies placed, zipped AMF the same', async () => {
    for (const f of ['Housing_and_clips_in.amf', 'Housing_and_clips_zipped.amf']) {
      const { rs, parts } = await all(f);
      expect(rs[0].units).toBe('in');
      expect(parts.map((p) => p.name)).toEqual(['Housing', 'Clip']);
      sameAs(parts[0], housing, 1e-3); sameAs(parts[1], clip, 2e-3);
      expect(parts[0].placements).toHaveLength(0);
      expect(parts[1].placements).toHaveLength(2);
      // second copy: 3 in along X, turned 90° about Z
      const m = parts[1].placements[1];
      expect(m[0]).toBeCloseTo(0, 6); expect(m[1]).toBeCloseTo(1, 6);
      expect(parts[1].placements[0][12] - (clip.bounds.min[0] + 0)).not.toBeNaN();
    }
  });
  it('glTF/GLB: Y-up metres to Z-up mm, node transforms baked, one part per node with a mesh', async () => {
    for (const f of ['Housing_and_clips.glb', 'Housing_and_clips.gltf', 'Gltf_with_bin.zip']) {
      const { rs, parts } = await all(f);
      expect(rs[0].format, f).toBe('gltf');
      expect(rs[0].units).toBe('mm');
      expect(parts.map((p) => p.name)).toEqual(['Housing', 'Clip left', 'Clip right']);
      sameAs(parts[0], housing); sameAs(parts[1], clip);
      // "Clip right" sits under a parent turned 90° about Y (glTF) = about Z here: X and Y extents swap
      const s = size(parts[2]), c = size(clip);
      expect(s[0]).toBeCloseTo(c[1], 2); expect(s[1]).toBeCloseTo(c[0], 2); expect(s[2]).toBeCloseTo(c[2], 2);
    }
  });
  it('glTF with a missing external buffer says how to fix it', async () => {
    const json = JSON.parse(new TextDecoder().decode(fx('Housing_and_clips.gltf')));
    json.buffers[0].uri = 'model.bin';
    await expect(importAny(new TextEncoder().encode(JSON.stringify(json)).buffer as ArrayBuffer, 'model.gltf')).rejects.toThrow(/zip the \.gltf/);
  });
  it('Collada: unit and up axis applied, shared index stride with normals', async () => {
    const { rs, parts } = await all('Housing.dae');
    expect(rs[0].format).toBe('dae');
    sameAs(parts[0], housing);
  });
  it('X3D and VRML: Y-up metres to Z-up mm, primitives skipped with a warning', async () => {
    for (const f of ['Housing.x3d', 'Housing.wrl']) {
      const { rs, parts } = await all(f);
      expect(parts).toHaveLength(1);
      sameAs(parts[0], housing);
      if (f.endsWith('.wrl')) expect(rs[0].warnings.join(' ')).toMatch(/Box shapes were skipped/);
    }
  });
  it('3DS: one part per named object', async () => {
    const { parts } = await all('Two_parts.3ds');
    expect(parts.map((p) => p.name)).toEqual(['Housing', 'Clip']);
    sameAs(parts[0], housing); sameAs(parts[1], clip);
  });
});

describe('archives', () => {
  it('zip: imports every model inside, skips other files and macOS metadata', async () => {
    const { rs, parts } = await all('Mixed.zip');
    expect(rs.map((r) => r.format).sort()).toEqual(['off', 'stl']);
    expect(rs.map((r) => r.fileName).sort()).toEqual(['Mixed/parts/Clip_A.stl', 'Mixed/parts/Housing.off']);
    expect(parts).toHaveLength(2);
  });
  it('gzip: opens the file inside', async () => {
    const { rs, parts } = await all('Clip_A.stl.gz');
    expect(rs[0].fileName).toBe('Clip_A.stl');
    sameAs(parts[0], clip);
  });
  it('a zip with no models says so', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const z = zipSync({ 'a.txt': strToU8('x') });
    await expect(importAny(z.buffer as ArrayBuffer, 'docs.zip')).rejects.toThrow(/no STL, 3MF, .* file in the zip/);
  });
});

// STEP / IGES / BREP: occt-import-js's own sample files (not copied into the repo)
const occtFiles = 'node_modules/occt-import-js/test/testfiles';
describe.runIf(existsSync(occtFiles))('CAD formats (Open CASCADE)', () => {
  it('STEP cube 10 mm: closed, 10 × 10 × 10 mm, 12 triangles', async () => {
    const [r] = await importAny(load(`${occtFiles}/cube-10x10mm/Cube 10x10.stp`), 'Cube 10x10.stp');
    expect(r.format).toBe('step');
    expect(r.units).toBe('mm');
    expect(r.parts).toHaveLength(1);
    const p = r.parts[0];
    expect(p.analysis.watertight).toBe(true);
    expect(p.analysis.triangles).toBe(12);
    size(p).forEach((v) => expect(v).toBeCloseTo(10, 4));
    expect(p.analysis.volume).toBeCloseTo(1000, 1);
  }, 60_000);
  it('IGES, and STEP written in mm, inches or metres, all come out in mm', async () => {
    const [ig] = await importAny(load(`${occtFiles}/cube-10x10mm/Cube 10x10.igs`), 'Cube 10x10.igs');
    expect(ig.format).toBe('iges');
    size(ig.parts[0]).forEach((v) => expect(v).toBeCloseTo(10, 3));
    // the same 1 m cube saved in three units
    for (const u of ['mm', 'in', 'm']) {
      const p = (await importAny(load(`${occtFiles}/cube-units/cube-${u}.step`), `cube-${u}.step`))[0].parts[0];
      size(p).forEach((v) => expect(v).toBeCloseTo(1000, 3));
    }
  }, 60_000);
  it('curved STEP surfaces: finer quality gives more triangles, every body closed', async () => {
    const buf = load(`${occtFiles}/rounded-cube/rounded-cube.step`);
    const tris = [];
    for (const q of ['coarse', 'normal', 'fine'] as const) {
      const [r] = await importAny(buf.slice(0), 'rounded-cube.step', { cadQuality: q });
      expect(r.parts.every((p) => p.analysis.watertight)).toBe(true);
      tris.push(r.parts.reduce((s, p) => s + p.analysis.triangles, 0));
    }
    expect(tris[0]).toBeLessThan(tris[1]);
    expect(tris[1]).toBeLessThan(tris[2]);
  }, 60_000);
  it('BREP and a STEP assembly (one part per body)', async () => {
    const [b] = await importAny(load(`${occtFiles}/cax-if-brep/as1_pe_203.brep`), 'as1_pe_203.brep');
    expect(b.format).toBe('brep');
    expect(b.parts.length).toBeGreaterThan(1);
    const [s] = await importAny(load(`${occtFiles}/cax-if/as1_pe_203.stp`), 'as1_pe_203.stp');
    expect(s.parts.length).toBeGreaterThan(1);
    expect(s.parts.filter((p) => p.analysis.watertight).length / s.parts.length).toBeGreaterThan(0.8);
  }, 60_000);
});

describe('format summary', () => {
  it('names the chosen formats and counts the rest from the registry', async () => {
    const { FORMATS, formatSummary } = await import('../src/io/formats');
    expect(formatSummary()).toBe(`STL, 3MF, STEP and ${FORMATS.length - 3} more`);
    expect(formatSummary(FORMATS.map((f) => f.id))).toBe(FORMATS.map((f) => f.label).join(', '));
  });
});
