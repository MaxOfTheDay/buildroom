import { scene } from '../core/model/store';
import { GPU_ADVICE, type GpuReport } from '../viewport/gpu-check';

const SEEN_KEY = 'buildroom.gpuNoticeSeen';

/**
 * Say once per device and kind when the browser or system holds the 3D view back (gpu-check.ts): an info result
 * over the viewport naming it, with the fix in Settings › Graphics. Never again for the same kind, so a laptop
 * that is always on battery is told once, not every visit.
 */
export function noticeGpu(r: GpuReport) {
  let seen: string[] = [];
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'); } catch { /* private mode: say it this visit */ }
  const fresh = r.problems.find((p) => !seen.includes(p));
  if (!fresh) return;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, fresh])); } catch { /* not kept */ }
  if (scene.getState().result) return; // a command's result keeps its place; Settings still shows the problem
  scene.setState({ result: { id: Date.now(), text: `${GPU_ADVICE[fresh].title}. How to fix it: Settings › Graphics`, entry: -1, instances: [], undoable: false, tone: 'info' } });
}
