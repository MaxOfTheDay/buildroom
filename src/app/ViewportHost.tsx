import { useEffect, useRef, useState } from 'react';
import { Viewport, type CameraView, type ViewportStats } from '../viewport/viewport';
import { ViewTriad } from './ViewTriad';
import { PartMenu } from './PartMenu';
import { LockBadges } from './LockBadges';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { bindViewport } from '../viewport/bind';
import { PreviewBar } from './PreviewBar';
import { JobStrip } from './JobStrip';
import { ResultToast } from './ResultToast';
import { HEAT_LEGEND } from '../viewport/heatmap';
import { Interaction, type GizmoMode } from '../viewport/interaction';
import { installViewportShortcuts } from './shortcuts';
import { useScene, run, scene } from '../core/model/store';
import { useVolume } from './MachinePicker';
import { volumeLabel } from '../machines';
import { useIssues, setViewMode } from '../core/issues/store';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { Kbd } from '../ui/components/kbd';
import { Button } from '../ui/components/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { Box, Move, Rotate3d, Scan, type LucideIcon } from 'lucide-react';
import { isEditStage } from '../core/stages/stages';
import { loadSamples } from './samples';

export let activeViewport: Viewport | undefined;
export let activeInteraction: Interaction | undefined;

/** Toolbar button look on the dark viewport. */
const TB = 'rounded-md text-vp-ink hover:bg-vp-line hover:text-white data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[spacing=0]:rounded-md';
const CAMERA: [CameraView, string, string][] = [['iso', 'Iso', '0'], ['top', 'Top', '7'], ['front', 'Front', '1'], ['right', 'Right', '3']];
const TOOLS: [GizmoMode, string, string, LucideIcon][] = [['translate', 'Move', 'W', Move], ['rotate', 'Rotate', 'E', Rotate3d]];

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
  const editing = useScene((s) => isEditStage(s.stage));
  const [vpReady, setVpReady] = useState<Viewport>();
  const [interReady, setInterReady] = useState<Interaction>();
  /** A standard view of the selection, or of the whole volume when nothing is selected. */
  // the first parts in an empty build: frame the plate and the parts, not the whole volume
  useEffect(() => {
    if (empty || !vpReady) return;
    const t = setTimeout(() => { if (activeInteraction) vpReady.framePlate(activeInteraction.allBox()); }, 50);
    return () => clearTimeout(t);
  }, [empty, vpReady]);
  const goView = (v: CameraView) => { const i = activeInteraction; activeViewport?.view(v, i && scene.getState().selection.length ? i.selectionBox() : undefined); };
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
      setVpReady(vp);
      binding = bindViewport(vp);
      const inter = new Interaction(vp, binding);
      activeInteraction = inter;
      setInterReady(inter);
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
        <div className="vp-toolbar" role="toolbar" aria-label="Viewport">
          <ToggleGroup type="single" size="sm" aria-label="View mode" value={viewMode} onValueChange={(m) => { if (m) setViewMode(m as typeof viewMode); }}>
            {([['shaded', 'Shaded'], ['issues', 'Issues'], ['thickness', 'Wall thickness']] as const).map(([m, label]) => (
              <ToggleGroupItem key={m} value={m} className={TB}>{label}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          {editing && <>
            <span className="vp-sep" aria-hidden="true" />
            <ToggleGroup type="single" size="sm" aria-label="Transform tool" value={mode} disabled={!hasSelection}
              onValueChange={(m) => { if (m) activeInteraction?.setMode(m as GizmoMode); }}>
              {TOOLS.map(([m, label, key, Icon]) => (
                <Tooltip key={m}>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem value={m} aria-label={label} aria-keyshortcuts={key} className={TB}><Icon /><span className="vp-tool-label">{label}</span></ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>{hasSelection ? label : `${label}: select a part first`}<Kbd>{key}</Kbd></TooltipContent>
                </Tooltip>
              ))}
            </ToggleGroup>
          </>}
          <span className="vp-sep" aria-hidden="true" />
          <Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="ghost" aria-label="Camera views" className={TB}><Box /></Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>Camera views</TooltipContent>
            </Tooltip>
            <PopoverContent align="start" className="w-44 p-1.5">
              <div className="menu" role="group" aria-label="Camera views">
                {CAMERA.map(([v, label, key]) => (
                  <button key={v} onClick={() => goView(v)}>{label}<Kbd className="ml-auto">{key}</Kbd></button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" variant="ghost" aria-label={hasSelection ? 'Frame selection' : 'Frame all'} aria-keyshortcuts="F" className={TB}
                onClick={() => activeInteraction && activeViewport?.frameBox(activeInteraction.selectionBox())}><Scan /></Button>
            </TooltipTrigger>
            <TooltipContent>{hasSelection ? 'Frame selection' : 'Frame all'}<Kbd>F</Kbd></TooltipContent>
          </Tooltip>
        </div>
      )}
      {vpReady && interReady && <PartMenu vp={vpReady} inter={interReady} />}
      {vpReady && <LockBadges vp={vpReady} />}
      {vpReady && !empty && <ViewTriad vp={vpReady} onView={goView} />}
      {!empty && vol.known && <div className="vp-dims" aria-label="Build volume">{volumeLabel(vol.size, vol.shape)}</div>}
      {viewMode === 'issues' && <div className="vp-legend"><span><i style={{ background: 'var(--vp-error)' }} />Error</span><span><i style={{ background: 'var(--vp-warning)' }} />Warning</span><span><i style={{ background: 'var(--vp-problem)' }} />Problem area</span><span><i style={{ background: 'var(--vp-selected)' }} />Selected</span></div>}
      {viewMode === 'thickness' && <ThicknessLegend />}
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
      <ResultToast />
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
