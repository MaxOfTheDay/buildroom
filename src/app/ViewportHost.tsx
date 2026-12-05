import { useEffect, useRef, useState } from 'react';
import { Viewport, type ViewportStats } from '../viewport/viewport';
import { bindViewport } from '../viewport/bind';
import { PreviewBar } from './PreviewBar';
import { JobStrip } from './JobStrip';
import { HEAT_LEGEND } from '../viewport/heatmap';
import { Interaction, type GizmoMode } from '../viewport/interaction';
import { installViewportShortcuts } from './shortcuts';
import { useScene, run } from '../core/model/store';
import { useVolume } from './MachinePicker';
import { useIssues, setViewMode } from '../core/issues/store';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { Kbd } from '../ui/components/kbd';
import { Button } from '../ui/components/button';
import { loadSamples } from './samples';

export let activeViewport: Viewport | undefined;
export let activeInteraction: Interaction | undefined;

const showStats = () => /[?&]stats\b/.test(location.search) || import.meta.env.DEV;

export function ViewportHost() {
  const ref = useRef<HTMLDivElement>(null);
  const [stats, setStats] = useState<ViewportStats>();
  const [error, setError] = useState<string>();
  const empty = useScene((s) => Object.keys(s.build.instances).length === 0);
  const { vol } = useVolume();
  const [dragging, setDragging] = useState(false);
  const [mode, setMode] = useState<GizmoMode>('translate');
  const hasSelection = useScene((s) => s.selection.length > 0);
  const viewMode = useIssues((s) => s.viewMode);
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) void run('parts.import', { files });
  };

  useEffect(() => {
    const vp = new Viewport(ref.current!);
    let binding: ReturnType<typeof bindViewport> | undefined;
    let alive = true;
    const cleanup: (() => void)[] = [];
    vp.init().then(() => {
      if (!alive) return;
      activeViewport = vp;
      binding = bindViewport(vp);
      const inter = new Interaction(vp, binding);
      activeInteraction = inter;
      setMode(inter.mode);
      inter.onChange(() => setMode(inter.mode));
      cleanup.push(() => inter.dispose(), installViewportShortcuts(vp, inter));
      let last = 0;
      vp.onStats((s) => { const now = performance.now(); if (now - last > 250 || !s.interacting) { last = now; setStats({ ...s }); } });
      vp.invalidate();
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { alive = false; for (const c of cleanup) c(); binding?.unbind(); vp.dispose(); if (activeViewport === vp) { activeViewport = undefined; activeInteraction = undefined; } };
  }, []);

  return (
    <div className="viewport" ref={ref} aria-label="3D viewport"
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      {dragging && <div className="vp-drop">Drop to import</div>}
      {!empty && (
        <ToggleGroup type="single" size="sm" aria-label="View mode" className="vp-toolbar" value={viewMode}
          onValueChange={(m) => { if (m) setViewMode(m as typeof viewMode); }}>
          {([['shaded', 'Shaded'], ['issues', 'Issues'], ['thickness', 'Wall thickness']] as const).map(([m, label]) => (
            <ToggleGroupItem key={m} value={m}
              className="rounded-md text-vp-ink hover:bg-vp-line hover:text-white data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[spacing=0]:rounded-md">
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {viewMode === 'issues' && <div className="vp-legend"><span><i style={{ background: '#f08a5d' }} />Error</span><span><i style={{ background: '#e0b65a' }} />Warning</span><span><i style={{ background: '#ff2d55' }} />Problem area</span><span><i style={{ background: '#7fa0ff' }} />Selected</span></div>}
      {viewMode === 'thickness' && <ThicknessLegend />}
      {!empty && (
        <ToggleGroup type="single" size="sm" aria-label="Transform tool" className="vp-toolbar tools" value={mode} disabled={!hasSelection}
          onValueChange={(m) => { if (m) activeInteraction?.setMode(m as GizmoMode); }}>
          {(['translate', 'rotate', 'scale'] as const).map((m, i) => (
            <ToggleGroupItem key={m} value={m} title={['W', 'E', 'R'][i]}
              className="rounded-md text-vp-ink hover:bg-vp-line hover:text-white data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[spacing=0]:rounded-md">
              {['Move', 'Rotate', 'Scale'][i]}<Kbd className="bg-transparent text-current opacity-60">{['W', 'E', 'R'][i]}</Kbd>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {error && <div className="vp-empty"><div><b>The viewport could not start</b>{error}</div></div>}
      {!error && empty && (
        <div className="vp-empty">
          <div>
            <b>Drop STL or 3MF files here</b>Parts land on the build plate of the selected machine. No files at hand? Start with a sample.
            <div className="vp-empty-actions">
              <Button size="sm" onClick={() => void loadSamples('starter')}>Load sample build</Button>
              <Button size="sm" variant="outline" onClick={() => void loadSamples('issues', 'inspect')}>Try Inspect with broken parts</Button>
            </div>
          </div>
        </div>
      )}
      {!vol.known && <div className="vp-warning">Build volume unknown for this machine. Set it in the Machine stage to check parts against it.</div>}
      {stats && showStats() && (
        <div className="vp-stats" aria-live="off">
          <span>Backend</span><b>{stats.backend}</b>
          <span>Frames drawn</span><b>{stats.framesDrawn}</b>
          <span>Last frame</span><b>{stats.lastFrameMs.toFixed(1)} ms</b>
          <span>FPS moving</span><b>{stats.interactiveFps ? stats.interactiveFps.toFixed(0) : '–'}</b>
          <span>Pixel ratio</span><b>{stats.pixelRatio.toFixed(2)}</b>
          <span>Triangles</span><b>{stats.triangles.toLocaleString()}</b>
          <label htmlFor="lod">Detail</label>
          <select id="lod" defaultValue="auto" style={{ background: 'transparent', color: '#fff', border: 0, textAlign: 'right' }}
            onChange={(e) => { const vp = activeViewport; if (!vp) return; vp.parts.forceLevel = e.target.value === 'auto' ? undefined : Number(e.target.value); vp.invalidate(); }}>
            <option value="auto">Auto (LOD)</option><option value="0">Full</option><option value="1">Medium</option><option value="2">Low</option>
          </select>
        </div>
      )}
      <JobStrip />
      <PreviewBar />
      <div className="vp-hint">Click to select · Shift+drag to box-select · drag to orbit · right-drag to pan · F to frame</div>
    </div>
  );
}

function ThicknessLegend() {
  const minWall = useIssues((s) => s.minWall);
  const measuring = useIssues((s) => s.measuring);
  return (
    <div className="vp-legend">
      <span><i style={{ background: HEAT_LEGEND.thin }} />Below {minWall} mm</span>
      <span><i style={{ width: 60, background: `linear-gradient(90deg, ${HEAT_LEGEND.lo}, ${HEAT_LEGEND.hi})` }} />{minWall} to {+(minWall * 3).toFixed(2)} mm and thicker</span>
      <span><i style={{ background: HEAT_LEGEND.unknown }} />{measuring ? 'Measuring…' : 'Not measured'}</span>
    </div>
  );
}
