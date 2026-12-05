/// <reference lib="webworker" />
/** Pool member for wall thickness: measures one triangle range and streams results back. */
import { expose, transfer } from 'comlink';
import { wallThickness } from './thickness';

const api = {
  measure(positions: Float32Array, indices: Uint32Array, minWall: number, range: [number, number], onChunk: (from: number, values: Float32Array) => void) {
    wallThickness({ positions, indices }, minWall, 50, range, (from, values) => onChunk(from, transfer(values, [values.buffer as ArrayBuffer])));
    return true;
  },
};
export type ThicknessWorkerApi = typeof api;
expose(api);
