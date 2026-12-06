/**
 * Wireframe by vertex pulling (parts.ts `WireMaterial`): GPU line primitives cost ~3× a solid frame on Max's laptop
 * (Intel Gen-9: 66 ms vs 17 ms for the 300-part ?bench scene, at any canvas size), so Wireframe draws the triangles
 * instead and keeps only the pixels next to an edge. The vertex shader reads each corner from two textures, the
 * part's vertices (shared by every detail level) and a level's corner indices, the same layout as the wall-thickness
 * heatmap (src/geometry/heat-textures.ts); the corner number (vertex index mod 3) gives the barycentric coordinate.
 * Textures are made on first use in Wireframe, per part and per detail level drawn.
 */
import * as THREE from 'three/webgpu';
import { HEAT_TEX_WIDTH as W, positionTexels, indexTexels, rowsFor } from '../geometry/heat-textures';

function dataTexture(data: Float32Array | Uint32Array, rows: number, format: THREE.PixelFormat, type: THREE.TextureDataType) {
  const t = new THREE.DataTexture(data, W, rows, format, type);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
/** Vertex positions as RGBA float texels. */
export const wirePositions = (positions: Float32Array) => dataTexture(positionTexels(positions), rowsFor(positions.length / 3), THREE.RGBAFormat, THREE.FloatType);
/** A level's corner indices as unsigned texels. */
export const wireIndices = (indices: Uint32Array) => dataTexture(indexTexels(indices), rowsFor(indices.length), THREE.RedIntegerFormat, THREE.UnsignedIntType);
