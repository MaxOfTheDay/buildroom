/**
 * Can this browser draw the viewport at all? WebGPURenderer uses WebGPU and falls back to WebGL 2 by itself;
 * with neither (hardware acceleration off, a blocked GPU, a very old browser) it fails deep inside its
 * start-up. Asked first, so the viewport can say what is wrong while the rest of the app keeps working.
 */
export type GpuSupport = 'webgpu' | 'webgl2' | null;

export function gpuSupport(): GpuSupport {
  if (typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) return 'webgpu';
  if (typeof document === 'undefined') return null;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return null;
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // give the probe's context back at once
    return 'webgl2';
  } catch { return null; }
}
