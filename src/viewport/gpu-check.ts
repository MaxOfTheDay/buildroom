/**
 * What the browser and system give the 3D view, and what is holding it back (Settings › Graphics, ?bench card).
 * Browser and system settings decide most of the speed: software rendering when hardware acceleration is off or
 * the GPU is blocked, WebGL 2 when WebGPU is turned off or blocklisted, frames capped at 30 by an energy or battery
 * saver, the integrated GPU on a laptop with two (Chrome uses the GPU it already runs on and ignores the page's
 * powerPreference; the system's graphics settings or chrome://flags/#force-high-performance-gpu decide).
 * The page can't change any of these; it can notice them, say how to fix them, and draw less where it must.
 */
import { create } from 'zustand';

export interface GpuFacts {
  backend: 'WebGPU' | 'WebGL 2' | '';
  /** Adapter or renderer name as the browser reports it ('' when hidden). */
  adapter: string;
  /** The browser has WebGPU (navigator.gpu), whether or not it gave an adapter. */
  webgpuInBrowser: boolean;
  /** Animation frames per second at idle (display refresh, or a cap). */
  fps?: number;
  /** On battery (Battery API, Chrome); undefined where unknown. */
  onBattery?: boolean;
}

export type GpuProblem = 'software' | 'no-webgpu' | 'capped';

export interface GpuReport extends GpuFacts {
  software: boolean;
  problems: GpuProblem[];
  /** One line for Settings and the ?bench card. */
  summary: string;
}

/** Renderer names of CPU rasterisers: SwiftShader (Chrome), llvmpipe / softpipe (Mesa), Microsoft Basic Render Driver. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software (adapter|renderer)|subzero/i;

/** Pure: facts → software, problems and a summary line (unit-tested). */
export function classifyGpu(f: GpuFacts): GpuReport {
  const software = SOFTWARE.test(f.adapter);
  const problems: GpuProblem[] = [];
  if (software) problems.push('software');
  else if (f.backend === 'WebGL 2' && f.webgpuInBrowser) problems.push('no-webgpu');
  // 30 per second (± a frame) at idle: an energy or battery saver caps animation frames, not the display
  if (f.fps !== undefined && f.fps > 20 && f.fps < 40) problems.push('capped');
  const parts = [f.backend || 'No GPU', f.adapter || 'GPU name hidden', software ? 'software rendering' : '', f.fps ? `${Math.round(f.fps)} frames/s` : '', f.onBattery ? 'on battery' : ''];
  return { ...f, software, problems, summary: parts.filter(Boolean).join(' · ') };
}

/** What each problem means and what fixes it, in the user's words. */
export const GPU_ADVICE: Record<GpuProblem, { title: string; fix: string }> = {
  software: {
    title: 'The 3D view is drawn by the CPU, not the graphics card',
    fix: 'Turn on “Use graphics acceleration when available” in the browser’s settings (System), then restart the browser. If it is on, the graphics driver may be blocked: update it. Buildroom draws less detail meanwhile.',
  },
  'no-webgpu': {
    title: 'The 3D view runs on WebGL 2: WebGPU is turned off or blocked for this graphics card',
    fix: 'Update the browser and the graphics driver; check chrome://gpu for “WebGPU: Hardware accelerated”. Everything works on WebGL 2, a little slower.',
  },
  capped: {
    title: 'The browser limits the 3D view to 30 frames a second',
    fix: 'Usually Energy saver or a battery saver: plug in, or turn it off in the browser’s Performance settings. On a laptop with two graphics cards, set the browser to “High performance” in the system’s graphics settings.',
  },
};

/** Median animation-frame rate over `ms` (only meaningful while the page is visible). */
export function measureFps(ms = 700): Promise<number | undefined> {
  if (typeof requestAnimationFrame !== 'function' || document.visibilityState !== 'visible') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const dts: number[] = [];
    let last = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      if (last) dts.push(now - last);
      last = now;
      if (now - t0 < ms) requestAnimationFrame(tick);
      else { dts.sort((a, b) => a - b); resolve(dts.length > 5 ? 1000 / dts[dts.length >> 1] : undefined); }
    };
    requestAnimationFrame(tick);
  });
}

type Backend = { isWebGPUBackend?: boolean; device?: { adapterInfo?: AdapterInfo }; gl?: WebGL2RenderingContext };
type AdapterInfo = { vendor?: string; architecture?: string; description?: string };

/** Adapter name from the running backend (WebGPU: the device's adapter info; WebGL 2: the unmasked renderer). */
export function adapterName(backend: Backend): string {
  try {
    if (backend.isWebGPUBackend) {
      const a = backend.device?.adapterInfo;
      return [a?.vendor, a?.architecture, a?.description].filter(Boolean).join(' ');
    }
    const gl = backend.gl;
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  } catch { return ''; }
}

export const gpuStore = create<{ report?: GpuReport }>(() => ({}));

/**
 * Whether the report may change what the app does (Auto quality, the one-time notice). Not under automation
 * (navigator.webdriver): CI smokes run on SwiftShader and check pixels and toasts as a GPU would draw them;
 * `?gpucheck` turns it on there.
 */
export const gpuActs = () => /[?&]gpucheck\b/.test(location.search) || !(navigator as { webdriver?: boolean }).webdriver;

/** Gather the facts for a running viewport, publish the report, and return it. */
export async function checkGpu(backend: Backend): Promise<GpuReport> {
  const battery = await (navigator as unknown as { getBattery?: () => Promise<{ charging: boolean }> }).getBattery?.().catch(() => undefined);
  const report = classifyGpu({
    backend: backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
    adapter: adapterName(backend),
    webgpuInBrowser: typeof navigator !== 'undefined' && 'gpu' in navigator,
    fps: await measureFps(),
    onBattery: battery ? !battery.charging : undefined,
  });
  gpuStore.setState({ report });
  return report;
}
