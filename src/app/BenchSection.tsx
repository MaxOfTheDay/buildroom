import { useEffect, useState } from 'react';
import { activeViewport } from './ViewportHost';
import { runBench, type BenchRow } from './bench';
import { Button } from '../ui/components/button';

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
  return `${backend}${gpu ? ` · ${gpu}` : ''} · ${navigator.hardwareConcurrency} CPU threads · ${devicePixelRatio}× display`;
}

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n));

/** ?bench: re-runs the spike's viewport benchmark inside the M1 viewport. */
export function BenchSection() {
  const [rows, setRows] = useState<BenchRow[]>([]);
  const [status, setStatus] = useState('');
  const [env, setEnv] = useState('');
  const [running, setRunning] = useState(false);
  useEffect(() => { const t = setInterval(() => { if (activeViewport?.stats.backend) { void environment(activeViewport.stats.backend).then(setEnv); clearInterval(t); } }, 200); return () => clearInterval(t); }, []);
  const start = async () => {
    const vp = activeViewport;
    if (!vp) return;
    setRunning(true); setRows([]);
    try { await runBench(vp, (r) => setRows((x) => [...x, r]), setStatus); setStatus('Done.'); }
    catch (e) { setStatus(`Failed: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setRunning(false); }
  };
  const text = () => `Buildroom M1 viewport benchmark — ${env}\n${rows.map((r) => `${r.step} ${r.mode}: ${r.triangles} triangles (${r.drawn} drawn, ${r.drawCalls} draw calls), ${r.fps.toFixed(1)} fps, p95 ${r.p95.toFixed(1)} ms, pixel ratio ${r.pixelRatio.toFixed(2)}`).join('\n')}`;
  return (
    <section>
      <h2>Viewport benchmark</h2>
      <p className="muted">{env || 'Starting…'}</p>
      <p className="muted">Same scene as the spike: 744 parts in a full chamber, orbiting for 4 s per step. “Plain” draws full detail at a fixed resolution, like the spike. “M1” uses level of detail and adaptive resolution, as when you orbit. Keep this tab visible; it takes about a minute. The last step draws the ×1 scene from 300 distinct parts (about 2.5 copies each), to show the cost of many different parts.</p>
      <div className="toolrow">
        <Button variant="primary" disabled={running} onClick={start}>Run benchmark</Button>
        <Button variant="outline" disabled={!rows.length || running} onClick={() => void navigator.clipboard.writeText(text())}>Copy results</Button>
      </div>
      {status && <p className="muted" aria-live="polite">{status}</p>}
      {rows.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead><tr style={{ textAlign: 'right' }}><th style={{ textAlign: 'left' }}>Step</th><th>Triangles</th><th>Drawn</th><th>Draw calls</th><th>FPS</th><th>p95 ms</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i} style={{ textAlign: 'right', borderTop: '1px solid var(--line-soft)' }}>
              <td style={{ textAlign: 'left' }}>{r.step} {r.mode}</td><td>{fmt(r.triangles)}</td><td>{fmt(r.drawn)}</td><td>{r.drawCalls}</td>
              <td style={{ fontWeight: 600, color: r.fps >= 55 ? 'var(--good)' : r.fps < 30 ? 'var(--bad)' : undefined }}>{r.fps.toFixed(0)}</td><td>{r.p95.toFixed(1)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}
