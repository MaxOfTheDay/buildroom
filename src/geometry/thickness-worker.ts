/// <reference lib="webworker" />
/** Pool member for wall thickness: measures one triangle range and streams results back. */
import { expose, transfer } from 'comlink';
import { wallThickness } from './thickness';
import { unpackMesh, type PackedMesh } from './bvh';

const api = {
  /** `packed` carries the mesh and its BVH (built once in the geometry worker), so nothing is rebuilt here. */
  measure(packed: PackedMesh, minWall: number, range: [number, number], onChunk: (from: number, values: Float32Array) => void) {
    wallThickness(unpackMesh(packed), minWall, 50, range, (from, values) => onChunk(from, transfer(values, [values.buffer as ArrayBuffer])));
    return true;
  },
};
export type ThicknessWorkerApi = typeof api;
expose(api);
