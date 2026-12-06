import type { Build, Id, Issue, MeshInspection } from '../model/types';
import { fmtLength } from '../units';
import type { MeshInfo } from '../model/types';
import type { FailedCheck } from './store';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * Mesh-quality issues for every part, located on the part's first instance.
 * Pure: inspections and mesh info are passed in.
 */
export function meshIssues(build: Readonly<Build>, inspections: (meshId: Id) => MeshInspection | undefined, info: (meshId: Id) => MeshInfo | undefined,
  failed: (meshId: Id) => FailedCheck | undefined = () => undefined): Issue[] {
  const out: Issue[] = [];
  const firstInstance = new Map<Id, Id>();
  for (const i of Object.values(build.instances)) if (!firstInstance.has(i.partId)) firstInstance.set(i.partId, i.id);
  for (const part of Object.values(build.parts)) {
    const instanceId = firstInstance.get(part.id);
    if (!instanceId) continue;
    const base = { partId: part.id, instanceId };
    const f = failed(part.meshId);
    // a check that could not run is never a pass: inspection guards errors (blocks release), wall thickness warnings
    if (f) out.push({ ...base, id: `${part.id}:check-failed`, severity: f.check === 'inspect' ? 'error' : 'warning', kind: 'check-failed', location: {},
      message: `${f.check === 'inspect' ? 'The mesh check' : 'Wall thickness measurement'} could not run (${f.message}). It runs again after the next change, or reload.` });
    const r = inspections(part.meshId);
    if (r) {
      if (r.openEdges > 0) out.push({ ...base, id: `${part.id}:open`, severity: 'error', kind: 'open-edges', location: { triangles: r.edgeProblemTriangles },
        message: `${plural(r.openEdges, 'open edge')}${r.holes ? ` in ${plural(r.holes, 'hole')}` : ''}. The mesh is not closed, so it cannot be sliced reliably.`, fixCommandId: 'parts.repair' });
      if (r.nonManifoldEdges > 0) out.push({ ...base, id: `${part.id}:nonmanifold`, severity: 'error', kind: 'non-manifold', location: { triangles: r.edgeProblemTriangles },
        message: `${plural(r.nonManifoldEdges, 'edge')} shared by more than two faces. Fix this in the source CAD or export again.` });
      if (r.flippedTriangles > 0) out.push({ ...base, id: `${part.id}:flipped`, severity: 'error', kind: 'flipped-normals', location: { triangles: r.flipped },
        message: `${plural(r.flippedTriangles, 'triangle')} ${r.flippedTriangles === 1 ? 'faces' : 'face'} inward, so inside and outside are ambiguous.`, fixCommandId: 'parts.repair' });
      if (r.degenerateTriangles > 0) out.push({ ...base, id: `${part.id}:degenerate`, severity: 'warning', kind: 'degenerate', location: {},
        message: `${plural(r.degenerateTriangles, 'triangle')} with no area. Harmless for most slicers; repair removes them.`, fixCommandId: 'parts.repair' });
      if (r.thickness && r.thickness.thin.length > 0) out.push({ ...base, id: `${part.id}:thin`, severity: 'warning', kind: 'thin-wall', location: { triangles: r.thickness.thin },
        message: `Walls down to ${fmtLength(r.thickness.min ?? minOf(r.thickness.perTriangle), 2)}, below the ${fmtLength(r.thickness.minWall, 2)} minimum${r.thickness.done < 1 ? ' (still measuring)' : ''}.` });
    }
    const mi = info(part.meshId);
    // a tiny part in a file without units, read as mm and not decided yet: probably inches or centimetres
    if (mi && part.unitsDetected === 'unknown' && !part.unitsRead && part.unitsAssumed !== 'in') {
      const ext = Math.max(...mi.bounds.max.map((v, k) => v - mi.bounds.min[k]));
      if (ext < TINY_MM) out.push({ ...base, id: `${part.id}:units`, severity: 'warning', kind: 'units', location: {},
        message: `Only ${fmtLength(ext, 2)} across. If the file was in inches or centimetres, set its file units.`, fixCommandId: 'parts.setUnits' });
    }
  }
  return out;
}

/** A unitless part smaller than this across is probably in inches or centimetres (the units warning). */
export const TINY_MM = 3;

function minOf(a: Float32Array) { let m = Infinity; for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i]; return m; }

export const severityRank = { error: 0, warning: 1, info: 2 } as const;
