import { describe, expect, it } from 'vitest';
import { classifyGpu } from '../src/viewport/gpu-check';

describe('classifyGpu', () => {
  const base = { backend: 'WebGPU' as const, adapter: 'intel gen-9', webgpuInBrowser: true, fps: 60 };
  it('reports nothing for a hardware WebGPU adapter at 60 frames/s', () => {
    const r = classifyGpu(base);
    expect(r.software).toBe(false);
    expect(r.problems).toEqual([]);
    expect(r.summary).toBe('WebGPU · intel gen-9 · 60 frames/s');
  });
  it('names software rasterisers', () => {
    for (const adapter of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Microsoft Basic Render Driver', 'google swiftshader'])
      expect(classifyGpu({ ...base, adapter }).problems).toContain('software');
  });
  it('flags WebGL 2 only when the browser has WebGPU', () => {
    expect(classifyGpu({ ...base, backend: 'WebGL 2' }).problems).toEqual(['no-webgpu']);
    expect(classifyGpu({ ...base, backend: 'WebGL 2', webgpuInBrowser: false }).problems).toEqual([]);
  });
  it('flags a 30 frames/s cap, not 60, 120 or unknown', () => {
    expect(classifyGpu({ ...base, fps: 30 }).problems).toEqual(['capped']);
    for (const fps of [60, 120, 144, undefined]) expect(classifyGpu({ ...base, fps }).problems).toEqual([]);
  });
});
