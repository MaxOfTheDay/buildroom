/**
 * Writes one fixture per import format into test/fixtures/formats/, all built from the STL fixtures
 * Housing_top and Clip_A (run after `npm run fixtures` has written the STLs). Each file exercises the
 * format's own conventions: Y-up and metres (glTF, Collada, X3D, VRML), units and constellations (AMF),
 * several objects (OBJ, 3DS), binary and ASCII (PLY), zip and gzip containers.
 * STEP/IGES/BREP are tested on occt-import-js's own sample files instead (no writer here).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, strToU8, zipSync } from 'fflate';
import { parseStl } from '../../src/io/importers/stl';
import type { Mesh } from '../../src/geometry/mesh';

const src = 'test/fixtures';
const dir = 'test/fixtures/formats';
mkdirSync(dir, { recursive: true });
const stl = (n: string): Mesh => { const b = readFileSync(`${src}/${n}.stl`); return parseStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };
const housing = stl('Housing_top'), clip = stl('Clip_A');
const f = (v: number) => +v.toFixed(6);
/** Z-up mm → Y-up metres: (x, y, z) → (x, z, −y) / 1000 */
const yUpM = (m: Mesh): Float32Array => { const p = new Float32Array(m.positions.length); for (let i = 0; i < p.length; i += 3) { p[i] = m.positions[i] / 1000; p[i + 1] = m.positions[i + 2] / 1000; p[i + 2] = -m.positions[i + 1] / 1000; } return p; };
const write = (name: string, data: string | Uint8Array) => writeFileSync(`${dir}/${name}`, data);

// OBJ: two objects, 1-based indices, Housing faces as quads where possible is overkill: triangles + one negative-index face set
{
  const out = ['# Buildroom fixture', 'o Housing'];
  const p = housing.positions;
  for (let i = 0; i < p.length; i += 3) out.push(`v ${f(p[i])} ${f(p[i + 1])} ${f(p[i + 2])}`);
  for (let i = 0; i < housing.indices.length; i += 3) out.push(`f ${housing.indices[i] + 1}/1 ${housing.indices[i + 1] + 1}/1 ${housing.indices[i + 2] + 1}/1`);
  out.push('o Clip');
  const n = clip.positions.length / 3;
  for (let i = 0; i < clip.positions.length; i += 3) out.push(`v ${f(clip.positions[i])} ${f(clip.positions[i + 1])} ${f(clip.positions[i + 2])}`);
  for (let i = 0; i < clip.indices.length; i += 3) out.push(`f ${clip.indices[i] - n} ${clip.indices[i + 1] - n} ${clip.indices[i + 2] - n}`); // negative = relative
  write('Two_parts.obj', out.join('\n') + '\n');
}

// PLY: ASCII and binary (little- and big-endian), with an extra vertex property and a uchar list count
for (const enc of ['ascii', 'binary_little_endian', 'binary_big_endian'] as const) {
  const nv = housing.positions.length / 3, nf = housing.indices.length / 3;
  const head = `ply\nformat ${enc} 1.0\ncomment Buildroom fixture\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`;
  if (enc === 'ascii') {
    const lines: string[] = [];
    for (let i = 0; i < nv; i++) lines.push(`${f(housing.positions[i * 3])} ${f(housing.positions[i * 3 + 1])} ${f(housing.positions[i * 3 + 2])} 200`);
    for (let i = 0; i < nf; i++) lines.push(`3 ${housing.indices[i * 3]} ${housing.indices[i * 3 + 1]} ${housing.indices[i * 3 + 2]}`);
    write('Housing_ascii.ply', head + lines.join('\n') + '\n');
  } else {
    const le = enc === 'binary_little_endian';
    const body = new DataView(new ArrayBuffer(nv * 13 + nf * 13));
    let o = 0;
    for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { body.setFloat32(o, housing.positions[i * 3 + k], le); o += 4; } body.setUint8(o++, 200); }
    for (let i = 0; i < nf; i++) { body.setUint8(o++, 3); for (let k = 0; k < 3; k++) { body.setInt32(o, housing.indices[i * 3 + k], le); o += 4; } }
    write(le ? 'Housing_le.ply' : 'Housing_be.ply', Buffer.concat([Buffer.from(head, 'latin1'), Buffer.from(body.buffer)]));
  }
}

// OFF
{
  const nv = housing.positions.length / 3, nf = housing.indices.length / 3;
  const lines = ['OFF', '# Buildroom fixture', `${nv} ${nf} 0`];
  for (let i = 0; i < nv; i++) lines.push(`${f(housing.positions[i * 3])} ${f(housing.positions[i * 3 + 1])} ${f(housing.positions[i * 3 + 2])}`);
  for (let i = 0; i < nf; i++) lines.push(`3 ${housing.indices[i * 3]} ${housing.indices[i * 3 + 1]} ${housing.indices[i * 3 + 2]}`);
  write('Housing.off', lines.join('\n') + '\n');
}

// AMF in inches, two objects, a constellation with two copies of the clip (one turned 90° on Z)
{
  const obj = (id: number, name: string, m: Mesh) => {
    const out = [`<object id="${id}"><metadata type="name">${name}</metadata><mesh><vertices>`];
    for (let i = 0; i < m.positions.length; i += 3) out.push(`<vertex><coordinates><x>${f(m.positions[i] / 25.4)}</x><y>${f(m.positions[i + 1] / 25.4)}</y><z>${f(m.positions[i + 2] / 25.4)}</z></coordinates></vertex>`);
    out.push('</vertices><volume>');
    for (let i = 0; i < m.indices.length; i += 3) out.push(`<triangle><v1>${m.indices[i]}</v1><v2>${m.indices[i + 1]}</v2><v3>${m.indices[i + 2]}</v3></triangle>`);
    out.push('</volume></mesh></object>');
    return out.join('');
  };
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<amf unit="inch" version="1.1">${obj(1, 'Housing', housing)}${obj(2, 'Clip', clip)}` +
    '<constellation id="10"><instance objectid="2"><deltax>1</deltax><deltay>0</deltay><deltaz>0</deltaz></instance>' +
    '<instance objectid="2"><deltax>3</deltax><deltay>0</deltay><deltaz>0</deltaz><rz>90</rz></instance></constellation></amf>\n';
  write('Housing_and_clips_in.amf', xml);
  write('Housing_and_clips_zipped.amf', zipSync({ 'model.amf': strToU8(xml) }));
}

// glTF: Y-up metres; the clip mesh is used by two nodes (one under a translated parent), so 3 parts
const glb = (json: object, bin: Uint8Array) => {
  let js = strToU8(JSON.stringify(json));
  const padJ = (4 - (js.length % 4)) % 4, padB = (4 - (bin.length % 4)) % 4;
  js = Uint8Array.from([...js, ...new Array(padJ).fill(0x20)]);
  const total = 12 + 8 + js.length + 8 + bin.length + padB;
  const out = new DataView(new ArrayBuffer(total));
  out.setUint32(0, 0x46546c67, true); out.setUint32(4, 2, true); out.setUint32(8, total, true);
  out.setUint32(12, js.length, true); out.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out.buffer).set(js, 20);
  out.setUint32(20 + js.length, bin.length + padB, true); out.setUint32(24 + js.length, 0x004e4942, true);
  new Uint8Array(out.buffer).set(bin, 28 + js.length);
  return new Uint8Array(out.buffer);
};
{
  const chunks: Uint8Array[] = [];
  let off = 0;
  const views: object[] = [], accessors: object[] = [];
  const add = (data: Float32Array | Uint16Array, target: number, extra: object) => {
    const bytes = new Uint8Array(data.buffer.slice(0));
    views.push({ buffer: 0, byteOffset: off, byteLength: bytes.length, target });
    accessors.push({ bufferView: views.length - 1, count: data instanceof Float32Array ? data.length / 3 : data.length, ...extra });
    chunks.push(bytes, new Uint8Array((4 - (bytes.length % 4)) % 4));
    off += bytes.length + ((4 - (bytes.length % 4)) % 4);
    return accessors.length - 1;
  };
  const minmax = (p: Float32Array) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); } return { min: mn, max: mx }; };
  const hp = yUpM(housing), cp = yUpM(clip);
  const aHP = add(hp, 34962, { componentType: 5126, type: 'VEC3', ...minmax(hp) });
  const aHI = add(Uint16Array.from(housing.indices), 34963, { componentType: 5123, type: 'SCALAR' });
  const aCP = add(cp, 34962, { componentType: 5126, type: 'VEC3', ...minmax(cp) });
  const aCI = add(Uint16Array.from(clip.indices), 34963, { componentType: 5123, type: 'SCALAR' });
  const bin = new Uint8Array(off);
  { let o = 0; for (const c of chunks) { bin.set(c, o); o += c.length; } }
  const json = {
    asset: { version: '2.0', generator: 'Buildroom fixture' },
    scene: 0, scenes: [{ nodes: [0, 1, 2] }],
    nodes: [
      { name: 'Housing', mesh: 0 },
      { name: 'Clip left', mesh: 1, translation: [0.05, 0, 0] },
      { name: 'Rack', translation: [0, 0, 0.05], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], children: [3] },
      { name: 'Clip right', mesh: 1, scale: [1, 1, 1] },
    ],
    meshes: [{ name: 'housing', primitives: [{ attributes: { POSITION: aHP }, indices: aHI }] }, { name: 'clip', primitives: [{ attributes: { POSITION: aCP }, indices: aCI }] }],
    accessors, bufferViews: views, buffers: [{ byteLength: bin.length }],
  };
  write('Housing_and_clips.glb', glb(json, bin));
  const b64 = Buffer.from(bin).toString('base64');
  write('Housing_and_clips.gltf', JSON.stringify({ ...json, buffers: [{ byteLength: bin.length, uri: `data:application/octet-stream;base64,${b64}` }] }));
  // separate .gltf + .bin, only readable together (zip)
  write('Gltf_with_bin.zip', zipSync({ 'scene/model.gltf': strToU8(JSON.stringify({ ...json, buffers: [{ byteLength: bin.length, uri: 'model%20data.bin' }] })), 'scene/model data.bin': bin }));
}

// Collada: Y-up, unit 0.001 m (mm), triangles with VERTEX + NORMAL inputs (2 indices per corner), node with <translate>
{
  // Y-up in mm: (x, y, z) → (x, z, −y)
  const yp: number[] = [];
  for (let i = 0; i < housing.positions.length; i += 3) yp.push(f(housing.positions[i]), f(housing.positions[i + 2]), f(-housing.positions[i + 1]));
  const p: number[] = [];
  for (const i of housing.indices) p.push(i, 0);
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><unit name="millimeter" meter="0.001"/><up_axis>Y_UP</up_axis></asset>
<library_geometries><geometry id="housing-mesh" name="Housing"><mesh>
<source id="housing-pos"><float_array id="housing-pos-array" count="${yp.length}">${yp.join(' ')}</float_array>
<technique_common><accessor source="#housing-pos-array" count="${yp.length / 3}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<source id="housing-nrm"><float_array id="housing-nrm-array" count="3">0 1 0</float_array><technique_common><accessor source="#housing-nrm-array" count="1" stride="3"/></technique_common></source>
<vertices id="housing-vtx"><input semantic="POSITION" source="#housing-pos"/></vertices>
<triangles count="${housing.indices.length / 3}"><input semantic="VERTEX" source="#housing-vtx" offset="0"/><input semantic="NORMAL" source="#housing-nrm" offset="1"/><p>${p.join(' ')}</p></triangles>
</mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="Scene"><node id="n1" name="Housing"><translate>10 20 30</translate><instance_geometry url="#housing-mesh"/></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>
`;
  write('Housing.dae', xml);
}

// X3D and VRML: Y-up metres, IndexedFaceSet under a Transform, plus a Box primitive (skipped with a warning)
{
  const hp = yUpM(housing);
  const point = Array.from(hp, (v) => +v.toFixed(7)).join(' ');
  const ci: number[] = [];
  for (let i = 0; i < housing.indices.length; i += 3) ci.push(housing.indices[i], housing.indices[i + 1], housing.indices[i + 2], -1);
  write('Housing.x3d', `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Interchange" version="3.3"><Scene>
<Transform DEF="Housing" translation="0.1 0 0"><Shape><Appearance><Material/></Appearance>
<IndexedFaceSet coordIndex="${ci.join(' ')}"><Coordinate point="${point}"/></IndexedFaceSet></Shape></Transform>
</Scene></X3D>
`);
  write('Housing.wrl', `#VRML V2.0 utf8
# Buildroom fixture
WorldInfo { title "Housing" }
DEF Housing Transform {
  translation 0.1 0 0
  children [
    Shape {
      appearance Appearance { material Material { diffuseColor 0.8 0.8 0.8 } }
      geometry IndexedFaceSet {
        coord DEF HousingCoords Coordinate { point [ ${point} ] }
        coordIndex [ ${ci.join(', ')} ]
      }
    }
    Shape { geometry Box { size 1 1 1 } }
  ]
}
`);
}

// 3DS: two named objects
{
  const chunk = (id: number, ...parts: Uint8Array[]) => { const len = 6 + parts.reduce((s, p) => s + p.length, 0); const h = new DataView(new ArrayBuffer(6)); h.setUint16(0, id, true); h.setUint32(2, len, true); return Buffer.concat([Buffer.from(h.buffer), ...parts]); };
  const mesh3ds = (name: string, m: Mesh) => {
    const nv = m.positions.length / 3, nf = m.indices.length / 3;
    const v = new DataView(new ArrayBuffer(2 + nv * 12)); v.setUint16(0, nv, true);
    for (let i = 0; i < nv * 3; i++) v.setFloat32(2 + i * 4, m.positions[i], true);
    const fc = new DataView(new ArrayBuffer(2 + nf * 8)); fc.setUint16(0, nf, true);
    for (let i = 0; i < nf; i++) { for (let k = 0; k < 3; k++) fc.setUint16(2 + i * 8 + k * 2, m.indices[i * 3 + k], true); fc.setUint16(2 + i * 8 + 6, 7, true); }
    return chunk(0x4000, Buffer.from(name + '\0', 'latin1'), chunk(0x4100, chunk(0x4110, new Uint8Array(v.buffer)), chunk(0x4120, new Uint8Array(fc.buffer))));
  };
  write('Two_parts.3ds', chunk(0x4d4d, chunk(0x0002, new Uint8Array([3, 0, 0, 0])), chunk(0x3d3d, mesh3ds('Housing', housing), mesh3ds('Clip', clip))));
}

// containers: a zip of mixed formats (and a file it can't read), a gzipped STL
{
  const rd = (n: string) => new Uint8Array(readFileSync(n));
  write('Mixed.zip', zipSync({ 'parts/Housing.off': rd(`${dir}/Housing.off`), 'parts/Clip_A.stl': rd(`${src}/Clip_A.stl`), 'README.txt': strToU8('not a model'), '__MACOSX/._Clip_A.stl': new Uint8Array(4) }));
  write('Clip_A.stl.gz', gzipSync(rd(`${src}/Clip_A.stl`)));
}
console.log(`wrote format fixtures to ${dir}`);
