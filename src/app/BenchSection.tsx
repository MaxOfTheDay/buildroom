import { useEffect, useState } from 'react';
import { activeInteraction, activeViewport } from './ViewportHost';
import { runInteractionBench, type InteractionRow } from './bench-interaction';
import { BUILD_INFO } from './about';
import { runBench, type BenchRow } from './bench';
import { Button } from '../ui/components/button';
import { gpuStore } from '../viewport/gpu-check';
import { Dialog, DialogContent, DialogTitle } from '../ui/components/dialog';

export const benchMode = () => /[?&]bench\b/.test(location.search);

async function environment(backend: string) {
  let gpu = '';
  try {
    if (backend === 'WebGPU') {
      const a = await (navigator as unknown as { gpu: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } }).gpu.requestAdapter();
      gpu = [a?.info?.vendor, a?.info?.architecture, a?.info?.description].filter(Boolean).join(' ');
    } else {
      const gl = document.createElement('canvas').getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      gpu = ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    }
  } catch { /* optional */ }
  // what the browser and system allow (gpu-check.ts): software rendering, WebGL fallback, a frame cap, battery
  const r = gpuStore.getState().report;
  const held = r ? [r.software && 'software rendering', r.fps && `${Math.round(r.fps)} frames/s idle`, r.problems.includes('capped') && 'CAPPED', r.onBattery && 'on battery', r.problems.includes('no-webgpu') && 'WebGPU unavailable'].filter(Boolean) : [];
  return `${backend}${gpu ? ` · ${gpu}` : ''} · ${navigator.hardwareConcurrency} CPU threads · ${devicePixelRatio}× display${held.length ? ` · ${held.join(' · ')}` : ''}`;
}

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n));
const passes = (r: InteractionRow) => (r.unit === 'fps' ? r.median >= r.target && (r.p95Max === undefined || r.p95 <= r.p95Max) : r.median <= r.target);
const val = (v: number, unit: 'ms' | 'fps') => (Number.isFinite(v) ? `${v.toFixed(unit === 'fps' ? 0 : v < 10 ? 1 : 0)}${unit === 'fps' ? ' fps' : ' ms'}` : '–');
const mark = (ok: boolean) => <span className={ok ? 'bench-pass' : 'bench-fail'}>{ok ? '✓' : '✕'}</span>;

/**
 * ?bench: the viewport benchmark (SPIKES.md §1) and the interaction benchmark (bench-interaction.ts), with a results
 * card meant for a screenshot: what ran where, each number next to its target, a tick or a cross.
 */
export function BenchSection() {
  const [rows, setRows] = useState<BenchRow[]>([]);
  const [irows, setIRows] = useState<InteractionRow[]>([]);
  const [status, setStatus] = useState('');
  const [env, setEnv] = useState('');
  const [running, setRunning] = useState(false);
  const [when, setWhen] = useState('');
  const [shown, setShown] = useState(false); // the results card, wide enough to read in one screenshot
  useEffect(() => { const t = setInterval(() => { if (activeViewport?.stats.backend) { void environment(activeViewport.stats.backend).then(setEnv); clearInterval(t); } }, 200); return () => clearInterval(t); }, []);
  const start = async (what: 'all' | 'orbit' | 'interaction') => {
    const vp = activeViewport, inter = activeInteraction;
    if (!vp || !inter) return;
    setRunning(true); setRows([]); setIRows([]); setWhen(new Date().toLocaleString());
    try {
      if (what !== 'interaction') await runBench(vp, (r) => setRows((x) => [...x, r]), setStatus);
      if (what !== 'orbit') await runInteractionBench(vp, inter, (r) => setIRows((x) => [...x, r]), setStatus);
      setStatus('Done.');
      setShown(true);
    } catch (e) { setStatus(`Failed: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setRunning(false); }
  };
  const head = `Buildroom ${BUILD_INFO.version}${BUILD_INFO.commit ? ` (${BUILD_INFO.commit})` : ''} benchmark · ${when}\n${env}`;
  const text = () => [head,
    ...rows.map((r) => `Orbit ${r.step} ${r.mode === 'M1' ? 'as in the app' : 'full detail'}: ${r.triangles} triangles (${r.drawn} drawn, ${r.drawCalls} draw calls), ${r.fps.toFixed(1)} fps, p95 ${r.p95.toFixed(1)} ms, pixel ratio ${r.pixelRatio.toFixed(2)}`),
    ...irows.map((r) => `${r.step} (${r.scene}): median ${val(r.median, r.unit)}, p95 ${r.unit === 'fps' ? r.note ?? '' : val(r.p95, r.unit)}, target ${r.unit === 'fps' ? '≥' : '≤'} ${r.target} ${r.unit}${r.p95Max !== undefined ? ` and p95 ≤ ${r.p95Max} ms` : ''}, ${passes(r) ? 'pass' : 'FAIL'}${r.note && r.unit === 'ms' ? ` (${r.note})` : ''}`)].join('\n');
  const passed = irows.filter(passes).length + rows.filter((r) => r.mode === 'M1' && r.fps >= 55).length;
  const total = irows.length + rows.filter((r) => r.mode === 'M1').length;
  return (
    <section>
      <h2>Benchmark</h2>
      <p className="muted">Two parts. <b>Orbit</b>: the spike’s scene, 744 copies in a full chamber at three mesh densities and from 300 distinct parts, the camera turning for 4 s per step; “full detail” draws everything at full resolution like the spike, “as in the app” uses detail levels and adaptive resolution. <b>Interaction</b>: hover, click, drag and orbit with a selection on the 300-part build, then one 1M-triangle part (outline, selection, Scale part preview), each timed from the input to the finished frame. About two minutes in all. Keep this tab in front and the mouse out of the 3D view. For WebGL 2, add <code>#webgl</code> to the address and reload.</p>
      <div className="toolrow">
        <Button variant="primary" disabled={running} onClick={() => void start('all')}>Run benchmark</Button>
        <Button variant="outline" disabled={running} onClick={() => void start('interaction')}>Interaction only</Button>
        <Button variant="outline" disabled={running} onClick={() => void start('orbit')}>Orbit only</Button>
        <Button variant="outline" disabled={(!rows.length && !irows.length) || running} onClick={() => void navigator.clipboard.writeText(text())}>Copy results</Button>
      </div>
      {status && <p className="muted" aria-live="polite">{status}</p>}
      {total > 0 && !running && <p>{mark(passed === total)} {passed} of {total} on target</p>}
      {(rows.length > 0 || irows.length > 0) && <Button variant="outline" onClick={() => setShown(true)}>Show results</Button>}
      <Dialog open={shown} onOpenChange={setShown}>
        <DialogContent className="bench-dialog sm:max-w-3xl" aria-describedby={undefined}>
          <DialogTitle className="text-base font-semibold">Benchmark results</DialogTitle>
        <div className="bench-card">
            <div className="bench-title">Buildroom {BUILD_INFO.version}{BUILD_INFO.commit ? ` · ${BUILD_INFO.commit}` : ''} · {when}</div>
            <div className="muted">{env}</div>
            {total > 0 && <div>{mark(passed === total)} {passed} of {total} on target</div>}
            {rows.length > 0 && (
              <table>
                <thead><tr><th className="bench-what">Orbit</th><th>Triangles</th><th>Drawn</th><th>Calls</th><th>FPS</th><th>p95</th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i}>
                    <td className="bench-what">{r.step} · {r.mode === 'M1' ? 'as in the app' : 'full detail'}</td><td>{fmt(r.triangles)}</td><td>{fmt(r.drawn)}</td><td>{r.drawCalls}</td>
                    <td className={r.fps >= 55 ? 'bench-pass' : r.fps < 30 ? 'bench-fail' : 'bench-value'}>{r.fps.toFixed(0)}</td><td>{r.p95.toFixed(0)} ms</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            {irows.length > 0 && (
              <table>
                <thead><tr><th className="bench-what">Interaction</th><th>Median</th><th>p95</th><th>Target</th><th aria-label="On target" /></tr></thead>
                <tbody>{irows.map((r, i) => (
                  <tr key={i}>
                    <td className="bench-what">{r.step}<span className="muted"> · {r.scene}{r.note ? ` · ${r.note}` : ''}</span></td>
                    <td className="bench-value">{val(r.median, r.unit)}</td>
                    <td>{r.unit === 'fps' ? (r.p95Max !== undefined ? val(r.p95, 'ms') : '') : val(r.p95, r.unit)}</td>
                    <td>{r.unit === 'fps' ? '≥' : '≤'} {r.target}{r.p95Max !== undefined && <span className="muted"> · p95 ≤ {r.p95Max} ms</span>}</td>
                    <td>{mark(passes(r))}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
