/// <reference lib="webworker" />
/**
 * Geometry worker: all heavy mesh work runs here, never on the main thread.
 * Exposed through comlink; meshes travel as transferable typed arrays.
 */
import { expose, transfer } from 'comlink';
import { analyzeMesh } from './analysis';
import { wallThickness } from './thickness';
import type { Mesh } from './mesh';

const api = {
  analyze(mesh: Mesh) {
    const r = analyzeMesh(mesh);
    return transfer(r, [r.problemTriangles.buffer]);
  },
  thickness(mesh: Mesh, minWall: number) {
    const r = wallThickness(mesh, minWall);
    return transfer(r, [r.perTriangle.buffer]);
  },
};

export type GeometryApi = typeof api;
expose(api);
