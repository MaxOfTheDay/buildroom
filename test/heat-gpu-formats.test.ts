/**
 * Guard for the blank wall-thickness heatmap on WebGPU: a WebGL format name in `internalFormat` (R32UI) was taken
 * verbatim as the GPU texture format, the index texture was never created and the part vanished. The textures must
 * leave `internalFormat` unset and resolve to real WebGPU formats; and a heatmap that fails its GPU check must
 * leave the part drawn shaded.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/geometry/client', async (orig) => {
  const real = await orig<typeof import('../src/geometry/client')>();
  const box = real.boxMesh(10, 10, 10);
  const { positionTexels, indexTexels } = await import('../src/geometry/heat-textures');
  return {
    ...real,
    geometryWorker: () => ({ heatTextures: async () => ({ positions: positionTexels(box.positions), indices: indexTexels(box.indices) }) }),
    meshes: { ...real.meshes, info: () => ({ triangles: box.indices.length / 3, bounds: { min: [-5, -5, 0], max: [5, 5, 10] } }), onRelease: () => () => {} },
  };
});

// @ts-expect-error three ships no types for its internal WebGPU utils; this is the function the backend calls.
import { getFormat as getFormatJs } from 'three/src/renderers/webgpu/utils/WebGPUTextureUtils.js';
const getFormat = getFormatJs as (texture: unknown, device: GPUDevice) => string;
import { makeHeatTextures, heatDraw, initHeatmaps } from '../src/viewport/heatmap';
import { positionTexels, indexTexels, valueTexels } from '../src/geometry/heat-textures';

const device = { features: new Set<string>() } as unknown as GPUDevice;

describe('heatmap textures on WebGPU', () => {
  it('leave internalFormat unset and resolve to valid GPU formats', () => {
    const p = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const { pos, idx, val } = makeHeatTextures(positionTexels(p), indexTexels(new Uint32Array([0, 1, 2])), valueTexels(1));
    for (const t of [pos, idx, val]) expect(t.internalFormat ?? null).toBeNull();
    expect(getFormat(pos, device)).toBe('rgba32float');
    expect(getFormat(idx, device)).toBe('r32uint');
    expect(getFormat(val, device)).toBe('r32float');
  });
});

describe('heatmap fallback', () => {
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it('a heatmap that fails its GPU check never replaces the shaded part', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const changed = vi.fn();
    initHeatmaps(changed, async () => false);
    expect(heatDraw('m-fail')).toBeUndefined();
    await settle();
    expect(heatDraw('m-fail')).toBeUndefined();     // caller keeps drawing the part shaded
    expect(changed).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a heatmap that throws in its GPU check also stays shaded', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    initHeatmaps(() => {}, async () => { throw new Error('GPU validation'); });
    heatDraw('m-throw');
    await settle();
    expect(heatDraw('m-throw')).toBeUndefined();
  });

  it('a verified heatmap is drawn', async () => {
    initHeatmaps(() => {}, async () => true);
    heatDraw('m-ok');
    await settle();
    expect(heatDraw('m-ok')?.triangles).toBe(12);
  });
});
