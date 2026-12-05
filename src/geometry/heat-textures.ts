/**
 * Texture layouts for the wall-thickness heatmap, which draws a mesh by vertex pulling: no triangle-soup copy,
 * the shader reads the shared vertices, the triangle's corner indices and its measured value from three textures.
 * Pure functions (tests, worker, main thread).
 */
/** Texels per row and the most rows: 8192 is WebGPU's guaranteed 2D texture size (WebGL2 devices give 8192 or more in practice). */
export const HEAT_TEX_WIDTH = 8192;
export const HEAT_TEX_MAX_ROWS = 8192;
/** The largest mesh the heatmap can draw: 3 index texels per triangle in at most 8192 × 8192 texels (about 22M triangles). */
export const HEAT_MAX_TRIANGLES = Math.floor((HEAT_TEX_WIDTH * HEAT_TEX_MAX_ROWS) / 3);

export const rowsFor = (texels: number, width = HEAT_TEX_WIDTH) => Math.max(1, Math.ceil(texels / width));

/** Vertex positions as RGBA float texels (one per vertex; WebGPU has no three-channel float format). */
export function positionTexels(positions: Float32Array, width = HEAT_TEX_WIDTH): Float32Array {
  const n = positions.length / 3;
  const out = new Float32Array(rowsFor(n, width) * width * 4);
  for (let v = 0; v < n; v++) { out[v * 4] = positions[v * 3]; out[v * 4 + 1] = positions[v * 3 + 1]; out[v * 4 + 2] = positions[v * 3 + 2]; }
  return out;
}

/** Corner indices, one unsigned texel each (texel 3t + c = corner c of triangle t), padded to whole rows. */
export function indexTexels(indices: Uint32Array, width = HEAT_TEX_WIDTH): Uint32Array {
  const out = new Uint32Array(rowsFor(indices.length, width) * width);
  out.set(indices);
  return out;
}

/** Not measured yet (NaN in the results). */
export const HEAT_UNKNOWN = -1;
/** No opposite wall found (Infinity in the results): drawn as the thickest colour. */
export const HEAT_FAR = 1e9;

/** One measured value per triangle as a float texel; NaN → HEAT_UNKNOWN, Infinity → HEAT_FAR. */
export function encodeHeat(values: ArrayLike<number>, out: Float32Array, from = 0) {
  for (let i = 0; i < values.length; i++) {
    const d = values[i];
    out[from + i] = Number.isNaN(d) ? HEAT_UNKNOWN : d === Infinity ? HEAT_FAR : d;
  }
  return out;
}
export const valueTexels = (triangles: number, width = HEAT_TEX_WIDTH) => new Float32Array(rowsFor(triangles, width) * width).fill(HEAT_UNKNOWN);
