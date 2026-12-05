/**
 * 3MF build package: one object per part (its mesh, in millimetres), one build item per placed
 * copy with its transform. Core 3MF spec; pure, runs in the geometry worker.
 */
import { zipSync, strToU8 } from 'fflate';
import { write3mfXml, CONTENT_TYPES, ROOT_RELS } from '../importers/3mf';
import type { Mesh } from '../../geometry/mesh';

export interface Build3mfRequest {
  parts: { name: string; meshId: string }[];
  items: { part: number; transform: number[] }[];
  metadata: Record<string, string>;
}

export function build3mf(req: Build3mfRequest, getMesh: (meshId: string) => Mesh | undefined): Uint8Array {
  const objects = req.parts.map((p, k) => {
    const mesh = getMesh(p.meshId);
    if (!mesh) throw new Error(`Mesh for ${p.name} is missing`);
    return { id: k + 1, name: p.name, mesh };
  });
  const xml = write3mfXml(objects, req.items.map((i) => ({ objectId: i.part + 1, transform: i.transform })), 'millimeter', req.metadata);
  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(ROOT_RELS),
    '3D/3dmodel.model': [strToU8(xml), { level: 6 }],
  }, { level: 0 });
}
