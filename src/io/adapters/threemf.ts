/**
 * 3MF build package: one object per part (its mesh, in millimetres), one build item per placed
 * copy with its transform. Core 3MF spec; pure, runs in the geometry worker.
 */
import { zipSync, strToU8 } from 'fflate';
import { write3mfXml, CONTENT_TYPES, ROOT_RELS } from '../importers/3mf';
import type { Mesh } from '../../geometry/mesh';
import type { LabelSpec } from '../../geometry/label';

export interface Build3mfRequest {
  parts: { name: string; meshId: string }[];
  items: { part: number; transform: number[]; label?: LabelSpec }[];
  metadata: Record<string, string>;
}

/**
 * `labelled` holds the engraved mesh of each labelled item (by item index): such a copy is its own
 * object, named after the part and its label.
 */
export function build3mf(req: Build3mfRequest, getMesh: (meshId: string) => Mesh | undefined, labelled = new Map<number, Mesh>()): Uint8Array {
  const objects: { id: number; name: string; mesh: Mesh }[] = req.parts.map((p, k) => {
    const mesh = getMesh(p.meshId);
    if (!mesh) throw new Error(`Mesh for ${p.name} is missing`);
    return { id: k + 1, name: p.name, mesh };
  });
  const items = req.items.map((i, k) => {
    const own = labelled.get(k);
    if (!own) return { objectId: i.part + 1, transform: i.transform };
    const id = objects.length + 1;
    objects.push({ id, name: `${req.parts[i.part].name} [${i.label?.text ?? ''}]`, mesh: own });
    return { objectId: id, transform: i.transform };
  });
  // parts whose every copy is labelled are not needed as shared objects
  const used = new Set(items.map((i) => i.objectId));
  const xml = write3mfXml(objects.filter((o) => used.has(o.id)), items, 'millimeter', req.metadata);
  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(ROOT_RELS),
    '3D/3dmodel.model': [strToU8(xml), { level: 6 }],
  }, { level: 0 });
}
