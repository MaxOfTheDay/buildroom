import type { Build, Id, Issue, MeshInspection } from '../model/types';
import { fmtLength } from '../units';
import type { MeshInfo } from '../model/types';
import type { FailedCheck } from './store';
import { ISSUE_HINTS as HINT } from './copy';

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
      title: 'Check failed', detail: `${f.check === 'inspect' ? 'Mesh check' : 'Wall thickness'}: ${f.message}`, hint: HINT['check-failed'] });
    const r = inspections(part.meshId);
    if (r) {
      if (r.openEdges > 0) out.push({ ...base, id: `${part.id}:open`, severity: 'error', kind: 'open-edges', location: { triangles: r.edgeProblemTriangles },
        title: 'Open edges', detail: `${plural(r.openEdges, 'edge')}${r.holes ? ` · ${plural(r.holes, 'hole')}` : ''}`, hint: HINT['open-edges'], fixCommandId: 'parts.repair' });
      if (r.nonManifoldEdges > 0) out.push({ ...base, id: `${part.id}:nonmanifold`, severity: 'error', kind: 'non-manifold', location: { triangles: r.edgeProblemTriangles },
        title: 'Non-manifold edges', detail: plural(r.nonManifoldEdges, 'edge'), hint: HINT['non-manifold'] });
      if (r.flippedTriangles > 0) out.push({ ...base, id: `${part.id}:flipped`, severity: 'error', kind: 'flipped-normals', location: { triangles: r.flipped },
        title: 'Inside-out faces', detail: plural(r.flippedTriangles, 'triangle'), hint: HINT['flipped-normals'], fixCommandId: 'parts.repair' });
      if (r.degenerateTriangles > 0) out.push({ ...base, id: `${part.id}:degenerate`, severity: 'warning', kind: 'degenerate', location: {},
        title: 'Empty triangles', detail: plural(r.degenerateTriangles, 'triangle'), hint: HINT.degenerate, fixCommandId: 'parts.repair' });
    }
    const mi = info(part.meshId);
    // a tiny part in a file without units, read as mm and not decided yet: probably inches or centimetres
    const ext = mi ? Math.max(...mi.bounds.max.map((v, k) => v - mi.bounds.min[k])) : Infinity;
    const unitsInDoubt = !!mi && part.unitsDetected === 'unknown' && !part.unitsRead && part.unitsAssumed !== 'in' && ext < TINY_MM;
    if (unitsInDoubt) out.push({ ...base, id: `${part.id}:units`, severity: 'warning', kind: 'units', location: {},
      title: 'Possibly wrong units', detail: `${fmtLength(ext, 2)} across`, hint: HINT.units, fixCommandId: 'parts.setUnits' });
    // size checks mean nothing while the size itself is in doubt: walls are reported once the units are set
    if (!unitsInDoubt && r?.thickness && r.thickness.thin.length > 0) out.push({ ...base, id: `${part.id}:thin`, severity: 'warning', kind: 'thin-wall', location: { triangles: r.thickness.thin },
      title: 'Thin walls', detail: `${fmtLength(r.thickness.min ?? minOf(r.thickness.perTriangle), 2)} (min ${fmtLength(r.thickness.minWall, 2)})${r.thickness.done < 1 ? ' · measuring' : ''}`, hint: HINT['thin-wall'] });
  }
  // warnings the user accepted as designed (parts.acceptIssue) stay listed, as accepted, and count nowhere
  for (const [k, x] of out.entries()) {
    const part = x.partId ? build.parts[x.partId] : undefined;
    if (x.severity === 'warning' && part?.accepted?.includes(x.kind)) out[k] = { ...x, severity: 'info', accepted: true, title: `${x.title}, accepted` };
  }
  return out;
}

/** Warning kinds that can be part of a design, so the user may accept them for a part (thin arms on a snowflake). */
export const ACCEPTABLE = new Set(['thin-wall']);

/** A unitless part smaller than this across is probably in inches or centimetres (the units warning). */
export const TINY_MM = 3;

function minOf(a: Float32Array) { let m = Infinity; for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i]; return m; }

export const severityRank = { error: 0, warning: 1, info: 2 } as const;
