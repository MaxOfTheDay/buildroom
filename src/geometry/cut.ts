/**
 * Plane cut with manifold-3d (WASM, Apache-2.0): splits a closed mesh into the parts on either
 * side of an axis-aligned plane, both closed (the cut face is filled). Runs in the geometry worker.
 */
import Module from 'manifold-3d';
import type { Mesh } from './mesh';

type Wasm = Awaited<ReturnType<typeof Module>>;
let wasm: Promise<Wasm> | undefined;

async function load(): Promise<Wasm> {
  const inBrowser = typeof self !== 'undefined' && typeof (self as { importScripts?: unknown }).importScripts === 'function' || typeof window !== 'undefined';
  let m: Wasm;
  if (inBrowser) {
    const { default: url } = await import('manifold-3d/manifold.wasm?url');
    m = await Module({ locateFile: () => url });
  } else {
    m = await Module();
  }
  m.setup();
  return m;
}
export const manifold = () => (wasm ??= load());

export type Axis = 'x' | 'y' | 'z';
const NORMAL: Record<Axis, [number, number, number]> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

function toMesh(g: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }): Mesh {
  const n = g.vertProperties.length / g.numProp;
  const positions = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) positions[v * 3 + k] = g.vertProperties[v * g.numProp + k];
  return { positions, indices: Uint32Array.from(g.triVerts) };
}

/** Pieces on the positive side (`above`) and negative side (`below`) of the plane axis = offset. Empty pieces are omitted. */
export async function cutMesh(mesh: Mesh, axis: Axis, offset: number): Promise<{ above?: Mesh; below?: Mesh }> {
  const { Manifold, Mesh: MMesh } = await manifold();
  const input = new MMesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices });
  input.merge();
  let solid: InstanceType<typeof Manifold>;
  try { solid = new Manifold(input); } catch {
    throw new Error('The part is not a closed, consistent solid. Repair it first.');
  }
  const status = solid.status();
  if (status !== 'NoError') { solid.delete(); throw new Error(`The part is not a closed, consistent solid (${status}). Repair it first.`); }
  const [a, b] = solid.splitByPlane(NORMAL[axis], offset);
  const out = { above: a.isEmpty() ? undefined : toMesh(a.getMesh()), below: b.isEmpty() ? undefined : toMesh(b.getMesh()) };
  a.delete(); b.delete(); solid.delete();
  return out;
}
