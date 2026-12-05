/**
 * Spike 2 — geometry: correctness on fixtures + scaling of the core operations.
 * Run: npm run spike:geometry   (writes spikes/geometry/results.json)
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { analyzeMesh } from '../../src/geometry/analysis';
import { wallThickness } from '../../src/geometry/thickness';
import { readStlSoup, parseStl, writeStl } from '../../src/io/importers/stl';
import { weld, type Mesh } from '../../src/geometry/mesh';
import { manifoldModule } from './parts';

const time = <T>(fn: () => T): [T, number] => {
  const t0 = performance.now();
  const r = fn();
  return [r, performance.now() - t0];
};
const ms = (v: number) => `${v.toFixed(0)} ms`;

// ---------- 1. correctness on fixtures ----------
console.log('\n1. Fixture analysis (min wall 0.8 mm)');
const fixtures: Record<string, unknown>[] = [];
for (const f of readdirSync('test/fixtures').filter((f) => f.endsWith('.stl')).sort()) {
  const buf = readFileSync(`test/fixtures/${f}`);
  const mesh = parseStl(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const r = analyzeMesh(mesh);
  const th = wallThickness(mesh, 0.8);
  const row = {
    file: f, triangles: r.triangles, watertight: r.watertight, holes: r.holes, openEdges: r.boundaryEdges,
    flippedEdges: r.flippedEdges, shells: r.shells, volumeCm3: +(r.volume / 1000).toFixed(2),
    minWallMm: +th.minThickness.toFixed(2), thinTriangles: th.thinTriangles,
  };
  fixtures.push(row);
  console.log(`  ${f.padEnd(28)} watertight=${String(r.watertight).padEnd(5)} holes=${r.holes} flipped=${r.flippedEdges} shells=${r.shells} vol=${row.volumeCm3}cm³ minWall=${row.minWallMm}mm thin=${th.thinTriangles}`);
}

// ---------- 2. scaling ----------
console.log('\n2. Scaling (dense organic part, single thread, Node)');
const { Manifold } = await manifoldModule();
const toMesh = (m: InstanceType<typeof Manifold>): Mesh => {
  const g = m.getMesh();
  const positions = new Float32Array((g.vertProperties.length / g.numProp) * 3);
  for (let v = 0; v < positions.length / 3; v++) for (let k = 0; k < 3; k++) positions[v * 3 + k] = g.vertProperties[v * g.numProp + k];
  return { positions, indices: Uint32Array.from(g.triVerts) };
};

const scaling: Record<string, number>[] = [];
for (const seg of [448, 1000, 1414, 2000]) {
  const shape = Manifold.sphere(40, seg).scale([1, 0.7, 1.6]).subtract(Manifold.cylinder(200, 6, 6, 64).translate([0, 0, -100]));
  const mesh = toMesh(shape);
  const tris = mesh.indices.length / 3;
  const stl = writeStl(mesh);
  const [soup, tRead] = time(() => readStlSoup(stl));
  const [welded, tWeld] = time(() => weld(soup));
  const [rep, tAnalyze] = time(() => analyzeMesh(welded));
  const [, tThick] = time(() => wallThickness(welded, 0.8));
  const [mf, tImport] = time(() => new Manifold({ numProp: 3, vertProperties: welded.positions, triVerts: welded.indices } as never));
  const [, tCut] = time(() => { const [a, b] = mf.splitByPlane([0, 0, 1], 5); a.numTri(); b.numTri(); });
  const [, tBool] = time(() => mf.subtract(Manifold.cube([20, 20, 4], true).translate([0, -28, 0])).numTri());
  const row = { triangles: tris, stlMB: +(stl.byteLength / 1e6).toFixed(1), readStlMs: tRead, weldMs: tWeld, analyzeMs: tAnalyze, wallThicknessMs: tThick, manifoldImportMs: tImport, cutMs: tCut, booleanMs: tBool };
  scaling.push(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Math.round(v * 10) / 10])));
  console.log(`  ${String(tris).padStart(8)} tris (${row.stlMB} MB): read ${ms(tRead)} · weld ${ms(tWeld)} · analyze ${ms(tAnalyze)} · wall ${ms(tThick)} · manifold import ${ms(tImport)} · cut ${ms(tCut)} · boolean ${ms(tBool)}  [watertight=${rep.watertight}]`);
}

writeFileSync('spikes/geometry/results.json', JSON.stringify({ date: new Date().toISOString(), env: `Node ${process.version}, ${process.arch}`, fixtures, scaling }, null, 2));
console.log('\nwritten spikes/geometry/results.json');
