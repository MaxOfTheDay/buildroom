/**
 * File → meshes, run inside the geometry worker (pure functions, no DOM).
 * Each imported part is re-centred: XY centre of its bounds at the origin, lowest point at Z = 0,
 * so gizmos pivot on the part. `placement` holds where the file put it (3MF build items), if anywhere.
 */
import { parseStl } from './importers/stl';
import { read3mf } from './importers/3mf';
import { bounds, dropCollapsed, type Mesh } from '../geometry/mesh';
import { analyzeMesh } from '../geometry/analysis';
import type { AnalysisSummary, SourceFormat, Units, Vec3 } from '../core/model/types';

export interface ImportedPart {
  name: string;
  mesh: Mesh;                        // re-centred
  bounds: { min: Vec3; max: Vec3 };  // of the re-centred mesh
  analysis: AnalysisSummary;
  /** Column-major transforms of the copies the file placed (3MF build items), already including the re-centring. Empty = let the app place it. */
  placements: number[][];
}

export interface ImportResult { fileName: string; format: SourceFormat; units: Units; parts: ImportedPart[]; warnings: string[] }

export function detectFormat(fileName: string, buf: ArrayBuffer): SourceFormat | undefined {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'stl') return 'stl';
  if (ext === '3mf') return '3mf';
  const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  if (b[0] === 0x50 && b[1] === 0x4b) return '3mf'; // zip
  return undefined;
}

export function summarize(mesh: Mesh): AnalysisSummary {
  const r = analyzeMesh(mesh);
  return { triangles: r.triangles, volume: r.volume, watertight: r.watertight, shells: r.shells, openEdges: r.boundaryEdges, flippedTriangles: r.flippedEdges };
}

/** Move a mesh so its XY centre is at 0 and its lowest point at Z = 0. Returns the offset that was removed. */
export function recentre(mesh: Mesh): { mesh: Mesh; offset: Vec3; bounds: { min: Vec3; max: Vec3 } } {
  const b = bounds(mesh);
  const off: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) { p[i] -= off[0]; p[i + 1] -= off[1]; p[i + 2] -= off[2]; }
  return { mesh, offset: off, bounds: { min: [b.min[0] - off[0], b.min[1] - off[1], 0], max: [b.max[0] - off[0], b.max[1] - off[1], b.max[2] - off[2]] } };
}

/** Compose a placement with the re-centring offset: world = item · T(offset) · recentred. */
export function withOffset(item: ArrayLike<number>, off: Vec3): number[] {
  const m = Array.from(item);
  m[12] += m[0] * off[0] + m[4] * off[1] + m[8] * off[2];
  m[13] += m[1] * off[0] + m[5] * off[1] + m[9] * off[2];
  m[14] += m[2] * off[0] + m[6] * off[1] + m[10] * off[2];
  return m;
}

/**
 * Clean-up every reader applies before analysis: drop triangles whose corners welded together.
 * Pushes one plain-language note per part that lost any.
 */
export function prepareMesh(raw: Mesh, partName: string, warnings: string[]): Mesh {
  const { mesh, dropped } = dropCollapsed(raw);
  if (dropped > 0) warnings.push(`${partName}: removed ${dropped.toLocaleString('en')} zero-size triangle${dropped === 1 ? '' : 's'}.`);
  return mesh;
}

const baseName = (f: string) => f.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

export type Reader = (buf: ArrayBuffer, fileName: string) => ImportResult;
const readers: Partial<Record<SourceFormat, Reader>> = {
  stl(buf, fileName) {
    const name = baseName(fileName), warnings: string[] = [];
    const raw = prepareMesh(parseStl(buf), name, warnings);
    if (raw.indices.length === 0) throw new Error('No triangles found');
    const { mesh, bounds: b } = recentre(raw);
    return { fileName, format: 'stl', units: 'unknown', warnings, parts: [{ name, mesh, bounds: b, analysis: summarize(mesh), placements: [] }] };
  },
  '3mf'(buf, fileName) {
    const m = read3mf(buf);
    const base = baseName(fileName);
    const warnings = [...m.warnings];
    const parts: ImportedPart[] = m.objects.map((o, i) => {
      const name = o.name?.trim() || (m.objects.length === 1 ? base : `${base} ${i + 1}`);
      const { mesh, offset, bounds: b } = recentre(prepareMesh(o.mesh, name, warnings));
      const placements = m.items.filter((it) => it.objectId === o.id).map((it) => withOffset(it.transform, offset));
      return { name, mesh, bounds: b, analysis: summarize(mesh), placements };
    });
    return { fileName, format: '3mf', units: m.units, parts, warnings };
  },
};
export const registerReader = (f: SourceFormat, r: Reader) => { readers[f] = r; };

export function importBuffer(buf: ArrayBuffer, fileName: string): ImportResult {
  const format = detectFormat(fileName, buf);
  const reader = format && readers[format];
  if (!reader) throw new Error(`${fileName}: unsupported file type. Use STL or 3MF.`);
  return reader(buf, fileName);
}
