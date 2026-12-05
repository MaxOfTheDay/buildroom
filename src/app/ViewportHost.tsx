import { useEffect, useRef, useState } from 'react';
import { settings, useSettings, type AppSettings } from '../core/settings';
import { useViewportScheme } from './viewport-scheme';
import { fmtLen, fmtLength } from '../core/units';
import { Viewport, type CameraView, type ViewportStats } from '../viewport/viewport';
import { ViewTriad } from './ViewTriad';
import { PartMenu } from './PartMenu';
import { PartStrip } from './PartStrip';
import { useFileDragging, useWindowFileDrop } from './drop';
import { drawerStore } from './drawer';
import { BuildMetrics } from './BuildMetrics';
import { SectionHandles, SectionStrip, SectionToggle, useSectionBinding } from './SectionView';
import { StatusLine } from './StatusLine';
import { LockBadges } from './LockBadges';
import { bindViewport } from '../viewport/bind';
import { PreviewBar } from './PreviewBar';
import { JobStrip } from './JobStrip';
import { ResultToast } from './ResultToast';
import { HEAT_LEGEND } from '../viewport/heatmap';
import { Interaction } from '../viewport/interaction';
import { installViewportShortcuts } from './shortcuts';
import { useScene, run, scene } from '../core/model/store';
import { useVolume } from './MachinePicker';
import { volumeLabel } from '../machines';
import { useIssues, setViewMode, type ViewMode } from '../core/issues/store';
import { Icon, type IconName } from '../ui/icons';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { Kbd } from '../ui/components/kbd';
import { Button } from '../ui/components/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { Scan } from 'lucide-react';
import { isEditStage } from '../core/stages/stages';
import { loadSamples } from './samples';
import { Hint } from '../ui/components/hint';
import { FORMAT_LIST } from '../io/formats';

export let activeViewport: Viewport | undefined;
export let activeInteraction: Interaction | undefined;

/** Toolbar button look on the dark viewport. The active item is styled by aria-checked: a tooltip trigger replaces data-state. */
const TB = 'rounded-md text-vp-ink hover:bg-vp-line hover:text-white aria-checked:bg-primary aria-checked:text-primary-foreground aria-checked:hover:bg-primary aria-checked:hover:text-white data-[spacing=0]:rounded-md';
const CAMERA: [CameraView, string, string, IconName][] = [['iso', 'Iso', '0', 'viewIso'], ['top', 'Top', '7', 'viewTop'], ['front', 'Front', '1', 'viewFront'], ['right', 'Right', '3', 'viewRight']];
const VIEW_MODES: [ViewMode, string, IconName][] = [['shaded', 'Shaded', 'shaded'], ['wireframe', 'Wireframe', 'wireframe'], ['xray', 'X-ray: see through parts', 'xray'], ['issues', 'Issues', 'inspect'], ['thickness', 'Wall thickness', 'thickness']];

/** Icon button tooltip with its key. */
function Tip({ text, k, side, children }: { text: string; k?: string; side: 'top' | 'right' | 'bottom' | 'left'; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{text}{k && <Kbd>{k}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}

const showStats = () => /[?&]stats\b/.test(location.search) || import.meta.env.DEV;

export function ViewportHost() {
  const ref = useRef<HTMLDivElement>(null);
  const [stats, setStats] = useState<ViewportStats>();
  const [error, setError] = useState<string>();
  const empty = useScene((s) => Object.keys(s.build.instances).length === 0);
  const { vol } = useVolume();
  useWindowFileDrop();
  const dragging = useFileDragging();
  const hasSelection = useScene((s) => s.selection.length > 0);
  const viewMode = useIssues((s) => s.viewMode);
  const editing = useScene((s) => isEditStage(s.stage));
  const stage = useScene((s) => s.stage);
  const [vpReady, setVpReady] = useState<Viewport>();
  // the viewport's own background scheme: its overlays read the --vp-* tokens of this data-theme
  const scheme = useViewportScheme();
  useEffect(() => { vpReady?.setScheme(scheme); }, [vpReady, scheme]);
  const [interReady, setInterReady] = useState<Interaction>();
  useSectionBinding(vpReady, interReady);
  /** A standard view of the selection, or of the whole volume when nothing is selected. */
  // the first parts in an empty build: frame the plate and the parts, not the whole volume
  useEffect(() => {
    if (empty || !vpReady) return;
    const t = setTimeout(() => { if (activeInteraction) vpReady.framePlate(activeInteraction.allBox()); }, 50);
    return () => clearTimeout(t);
  }, [empty, vpReady]);
  const goView = (v: CameraView) => { const i = activeInteraction; activeViewport?.view(v, i && scene.getState().selection.length ? i.selectionBox() : undefined); };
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
      // the part strip and the shortcuts set the edit mode; the gizmo follows
      inter.setMode(drawerStore.getState().mode);
      cleanup.push(drawerStore.subscribe((d) => { if (d.mode !== inter.mode) inter.setMode(d.mode); }));
      cleanup.push(() => inter.dispose(), installViewportShortcuts(vp, inter));
      // app settings the viewport follows (Settings menu)
      let quality: AppSettings['viewportQuality'] | undefined;
      const applySettings = (a: AppSettings) => { vp.navigation = a.navigation; if (a.viewportQuality !== quality) vp.setQuality(quality = a.viewportQuality); };
      applySettings(settings.getState());
      cleanup.push(settings.subscribe(applySettings));
      let last = 0;
      vp.onStats((s) => { const now = performance.now(); if (now - last > 250 || !s.interacting) { last = now; setStats({ ...s }); } });
      vp.invalidate();
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { alive = false; for (const c of cleanup) c(); binding?.unbind(); vp.dispose(); if (activeViewport === vp) { activeViewport = undefined; activeInteraction = undefined; } };
  }, []);

  return (
    <div className="viewport" data-theme={scheme} ref={ref} aria-label="3D viewport">
      {dragging && <div className="vp-drop">Drop files to add parts</div>}
      {!empty && <>
        {editing && <PartStrip stage={stage} />}
        <div className="vp-cluster vp-views" role="toolbar" aria-label="Views">
          <ToggleGroup type="single" size="sm" aria-label="View mode" value={viewMode} onValueChange={(m) => { if (m) setViewMode(m as ViewMode); }}>
            {VIEW_MODES.map(([m, label, icon]) => (
              <Tip key={m} text={label} side="bottom">
                <ToggleGroupItem value={m} aria-label={label} className={TB}><Icon name={icon} /></ToggleGroupItem>
              </Tip>
            ))}
          </ToggleGroup>
          <span className="vp-sep" aria-hidden="true" />
          <SectionToggle inter={interReady} className={`${TB} aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary`} />
        </div>
        <SectionStrip />
        {vpReady && interReady && <SectionHandles vp={vpReady} inter={interReady} />}
        <div className="vp-cluster vp-camera" role="toolbar" aria-label="Camera">
          <Tip text={hasSelection ? 'Frame selection' : 'Frame all'} k="F" side="top">
            <Button size="sm" variant="ghost" aria-label={hasSelection ? 'Frame selection' : 'Frame all'} aria-keyshortcuts="F" className={TB}
              onClick={() => activeInteraction && activeViewport?.frameBox(activeInteraction.selectionBox())}><Scan /></Button>
          </Tip>
          <span className="vp-sep" aria-hidden="true" />
          {CAMERA.map(([v, label, key, icon]) => (
            <Tip key={v} text={`${label} view`} k={key} side="top">
              <Button size="sm" variant="ghost" aria-label={`${label} view`} aria-keyshortcuts={key} className={TB} onClick={() => goView(v)}><Icon name={icon} /></Button>
            </Tip>
          ))}
        </div>
      </>}
      {vpReady && interReady && <PartMenu vp={vpReady} inter={interReady} />}
      {vpReady && <LockBadges vp={vpReady} />}
      {vpReady && !empty && <ViewTriad vp={vpReady} onView={goView} />}
      {!empty && (stage === 'place' || !editing ? <BuildMetrics suffix={vol.known ? volumeLabel(vol.size, vol.shape) : undefined} />
        : vol.known && <div className="vp-dims" aria-label="Build volume">{volumeLabel(vol.size, vol.shape)}</div>)}
      {viewMode === 'issues' && <div className="vp-legend"><span><i style={{ background: 'var(--vp-error)' }} />Error</span><span><i style={{ background: 'var(--vp-warning)' }} />Warning</span><span><i style={{ background: 'var(--vp-problem)' }} />Problem area</span><span><i style={{ background: 'var(--vp-selected)' }} />Selected</span></div>}
      {viewMode === 'thickness' && <ThicknessLegend />}
      {error && <div className="vp-empty"><div><b>The viewport could not start</b>{error}</div></div>}
      {!error && empty && (
        <div className="vp-empty">
          <div>
            <b>Drop 3D or CAD files here<Hint label="Supported files">{FORMAT_LIST}</Hint></b>or start with a sample
            <div className="vp-empty-actions">
              <Button size="sm" onClick={() => void loadSamples('starter')}>Load sample build</Button>
              <Button size="sm" variant="outline" onClick={() => void loadSamples('issues', 'inspect')}>Samples with problems</Button>
            </div>
          </div>
        </div>
      )}
      {!vol.known && <div className="vp-warning">Build volume unknown: set it under Machine.</div>}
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
      {!empty && <StatusLine vp={vpReady} inter={interReady} />}
    </div>
  );
}

function ThicknessLegend() {
  const minWall = useIssues((s) => s.minWall);
  const measuring = useIssues((s) => s.measuring);
  useSettings((s) => s.displayUnits);
  return (
    <div className="vp-legend">
      <span><i style={{ background: HEAT_LEGEND.thin }} />Below {fmtLength(minWall, 2)}</span>
      <span><i style={{ width: 60, background: `linear-gradient(90deg, ${HEAT_LEGEND.lo}, ${HEAT_LEGEND.hi})` }} />{fmtLen(minWall, 2)} to {fmtLength(minWall * 3, 2)} and thicker</span>
      <span><i style={{ background: HEAT_LEGEND.unknown }} />{measuring ? 'Measuring…' : 'Not measured'}</span>
    </div>
  );
}
