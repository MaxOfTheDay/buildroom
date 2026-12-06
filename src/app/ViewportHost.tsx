import { checkGpu, gpuActs, gpuStore } from '../viewport/gpu-check';
import { noticeGpu } from './gpu-notice';
import { bindFacePick } from './lay-flat';
import { bindLabelSpot } from './label-spot';
import { bindToolMarks } from './tool-marks';
import { bindDragReadout } from './drag-readout';
import { CutHandle, ScaleTrace } from './ToolHandles';
import { useEffect, useRef, useState } from 'react';
import { settings, type AppSettings } from '../core/settings';
import { useViewportScheme } from './viewport-scheme';
import { Viewport, type ViewportStats } from '../viewport/viewport';
import { ViewCube } from './ViewCube';
import { PartMenu } from './PartMenu';
import { PartStrip, ActionButton } from './PartStrip';
import { getAction, useActionContext } from './actions';
import { useFileDragging, useWindowFileDrop } from './drop';
import { drawerStore } from './drawer';
import { BuildMetrics } from './BuildMetrics';
import { HiddenChip } from './HiddenChip';
import { PointerChip } from '../ui/components/pointer-chip';
import { usePickChip } from './pick-chip';
import { SectionHandles, SectionStrip, SectionToggle, useSectionBinding } from './SectionView';
import { StatusLine } from './StatusLine';
import { LockBadges } from './LockBadges';
import { LabelTags } from './LabelTags';
import { IssueMarkers } from './IssueMarkers';
import { bindViewport } from '../viewport/bind';
import { PreviewBar } from './PreviewBar';
import { JobStrip } from './JobStrip';
import { ResultToast } from './ResultToast';
import { Interaction } from '../viewport/interaction';
import { installViewportShortcuts } from './shortcuts';
import { scene, useScene } from '../core/model/store';
import { useVolume } from './MachinePicker';
import { volumeLabel } from '../machines';
import { ViewMenus, ColourLegend } from './ViewMenus';
import { isEditStage } from '../core/stages/stages';
import { Toolbar } from '../ui/components/icon-button';
import { Button } from '../ui/components/button';
import { gpuSupport } from '../viewport/support';
import { Welcome } from './Welcome';
import { useAutosave } from './autosave';

export let activeViewport: Viewport | undefined;
export let activeInteraction: Interaction | undefined;


const showStats = () => /[?&]stats\b/.test(location.search) || import.meta.env.DEV;

const NO_GPU = 'Buildroom draws with WebGPU or WebGL 2, and neither is available. Turn on hardware acceleration in the browser\'s settings, or use an up-to-date Chrome, Edge, Firefox or Safari. Parts, checks and export still work.';
const LOST = 'The graphics driver was reset or ran out of memory. Your build is kept.';

/**
 * Frame statistics (?stats, dev server). Its own component with its own subscription: the viewport host used to keep
 * the numbers in its state, so every drawn frame re-rendered the whole viewport overlay (menus, cube, marks, status
 * line), stats shown or not. Hovering 150 parts spent ~30 ms of script per pointer move there.
 */
function StatsPanel({ vp }: { vp: Viewport }) {
  const [stats, setStats] = useState<ViewportStats>();
  useEffect(() => {
    let last = 0;
    const off = vp.onStats((s) => { const now = performance.now(); if (now - last > 250) { last = now; setStats({ ...s }); } });
    return () => { off(); };
  }, [vp]);
  if (!stats) return null;
  return (
    <div className="vp-stats" aria-live="off">
      <span>Backend</span><b>{stats.backend}</b>
      <span>Frames drawn</span><b>{stats.framesDrawn}</b>
      <span>Last frame</span><b>{stats.lastFrameMs.toFixed(1)} ms</b>
      <span>FPS moving</span><b>{stats.interactiveFps ? stats.interactiveFps.toFixed(0) : '–'}</b>
      <span>Pixel ratio</span><b>{stats.pixelRatio.toFixed(2)}</b>
      <span>Triangles</span><b>{stats.triangles.toLocaleString()}</b>
      <label htmlFor="lod">Detail</label>
      <select id="lod" defaultValue="auto" style={{ background: 'transparent', color: '#fff', border: 0, textAlign: 'right' }}
        onChange={(e) => { const v = activeViewport; if (!v) return; v.parts.forceLevel = e.target.value === 'auto' ? undefined : Number(e.target.value); v.invalidate(); }}>
        <option value="auto">Auto (LOD)</option><option value="0">Full</option><option value="1">Medium</option><option value="2">Low</option>
      </select>
    </div>
  );
}

export function ViewportHost() {
  const ref = useRef<HTMLDivElement>(null);
  const [noGpu] = useState(() => !gpuSupport()); // asked once, before any renderer is made
  const [startError, setError] = useState<string>();
  const error = noGpu ? NO_GPU : startError;
  // the GPU device or context was lost; Restart view makes a new viewport (generation) where the camera was
  const [lost, setLost] = useState(false);
  const [generation, setGeneration] = useState(0);
  const keptCamera = useRef<Viewport['cameraState']>(undefined);
  const restarted = useRef(false); // a restarted view keeps its camera instead of framing the plate
  const empty = useScene((s) => Object.keys(s.build.instances).length === 0);
  // parts are on their way (an import, the sample build, a restore): no invitation to add them while they come; the job strip says what is happening
  const arriving = useScene((s) => s.jobs.length > 0);
  // on load, wait for autosave to say whether a build comes back (usually a few ms), so the welcome card never flashes before a restored build;
  // at most a second: a slow restore is a job by then, and a stuck storage must not hide the card
  const starting = useAutosave((s) => s.status === 'starting');
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => { const t = setTimeout(() => setGraceOver(true), 1000); return () => clearTimeout(t); }, []);
  const welcome = empty && !arriving && !(starting && !graceOver);
  const { vol } = useVolume();
  useWindowFileDrop();
  const dragging = useFileDragging();
  const actions = useActionContext();
  const editing = useScene((s) => isEditStage(s.stage));
  const stage = useScene((s) => s.stage);
  const [vpReady, setVpReady] = useState<Viewport>();
  // the viewport's own background scheme: its overlays read the --vp-* tokens of this data-theme
  const scheme = useViewportScheme();
  useEffect(() => { vpReady?.setScheme(scheme); }, [vpReady, scheme]);
  const [interReady, setInterReady] = useState<Interaction>();
  useSectionBinding(vpReady, interReady);
  // the first parts in an empty build: frame the plate and the parts, not the whole volume
  useEffect(() => {
    if (empty || !vpReady) return;
    if (restarted.current) { restarted.current = false; return; }
    const t = setTimeout(() => { if (activeInteraction) vpReady.framePlate(activeInteraction.allBox()); }, 50);
    return () => clearTimeout(t);
  }, [empty, vpReady]);
  useEffect(() => {
    if (noGpu) return;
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
      // an open part tool owns the viewport: no gizmo until it closes and the edit mode comes back
      const gizmoMode = (d: ReturnType<typeof drawerStore.getState>) => (d.tool ? 'select' : d.mode);
      inter.setMode(gizmoMode(drawerStore.getState()));
      cleanup.push(drawerStore.subscribe((d) => { if (gizmoMode(d) !== inter.mode) inter.setMode(gizmoMode(d)); }));
      cleanup.push(bindFacePick(inter, vp), bindLabelSpot(inter, vp), bindToolMarks(vp), bindDragReadout(inter), () => inter.dispose(), installViewportShortcuts());
      // app settings the viewport follows (Settings menu)
      let quality: AppSettings['viewportQuality'] | undefined;
      const applySettings = (a: AppSettings) => {
        vp.navigation = a.navigation;
        // Auto on software rendering draws like Battery: the CPU draws every pixel (gpu-check.ts)
        const q = a.viewportQuality === 'auto' && gpuStore.getState().report?.software && gpuActs() ? 'battery' : a.viewportQuality;
        if (q !== quality) vp.setQuality(quality = q);
      };
      applySettings(settings.getState());
      cleanup.push(settings.subscribe(applySettings), gpuStore.subscribe(() => applySettings(settings.getState())));
      void checkGpu(vp.renderer.backend as Parameters<typeof checkGpu>[0]).then((r) => { if (alive && gpuActs()) noticeGpu(r); });
      cleanup.push(vp.onLost(() => { keptCamera.current = vp.cameraState; setLost(true); }));
      if (keptCamera.current) { vp.cameraState = keptCamera.current; keptCamera.current = undefined; restarted.current = Object.keys(scene.getState().build.instances).length > 0; }
      vp.invalidate();
    }).catch((e) => setError(`${NO_GPU} (${e instanceof Error ? e.message : String(e)})`));
    return () => {
      alive = false; for (const c of cleanup) c(); binding?.unbind();
      try { vp.dispose(); } catch { /* a lost device may refuse to release what it no longer has */ }
      if (activeViewport === vp) { activeViewport = undefined; activeInteraction = undefined; }
      setVpReady(undefined); setInterReady(undefined);
    };
  }, [generation, noGpu]);
  const restart = () => { setLost(false); setGeneration((g) => g + 1); };

  return (
    <div className="viewport" data-theme={scheme} ref={ref} aria-label="3D viewport">
      {dragging && <div className="vp-drop">Drop files to add parts</div>}
      {!empty && <>
        {editing && <PartStrip />}
        {/* top right, one column: what you see (view menus), the section tool, then the key for the colour choice */}
        <div className="vp-top-right">
          <Toolbar surface="viewport" label="Views" className="vp-views">
            <ViewMenus />
            <span className="vp-sep" aria-hidden="true" />
            <SectionToggle inter={interReady} />
          </Toolbar>
          <SectionStrip />
          <ColourLegend />
        </div>
        <HiddenChip />
        <PickChip />
        {vpReady && interReady && <SectionHandles vp={vpReady} inter={interReady} />}
        {vpReady && <CutHandle vp={vpReady} />}
        {vpReady && <ScaleTrace vp={vpReady} />}
        <Toolbar surface="viewport" label="Camera" className="vp-camera">
          <ActionButton action={getAction('view.frame')} c={actions} surface="viewport" tooltipSide="top" />
          <ActionButton action={getAction('view.iso')} c={actions} surface="viewport" tooltipSide="top" />
        </Toolbar>
      </>}
      {vpReady && interReady && <PartMenu vp={vpReady} inter={interReady} />}
      {vpReady && <LockBadges vp={vpReady} />}
      {vpReady && <LabelTags vp={vpReady} />}
      {vpReady && <IssueMarkers vp={vpReady} />}
      {vpReady && !empty && <ViewCube vp={vpReady} />}
      {!empty && (stage === 'place' || !editing ? <BuildMetrics suffix={vol.known ? volumeLabel(vol.size, vol.shape) : undefined} />
        : vol.known && <div className="vp-dims" aria-label="Build volume">{volumeLabel(vol.size, vol.shape)}</div>)}
      {error && <div className="vp-empty"><div><b>This browser can't draw the 3D view</b>{error}</div></div>}
      {!error && lost && <div className="vp-empty"><div className="vp-stopped"><b>The 3D view stopped</b>{LOST}<Button variant="primary" onClick={restart}>Restart view</Button></div></div>}
      {!error && !lost && welcome && <div className="vp-empty"><Welcome /></div>}
      {!vol.known && <div className="vp-warning">Build volume unknown: set it under Machine.</div>}
      {vpReady && showStats() && <StatsPanel vp={vpReady} />}
      <JobStrip />
      <ResultToast />
      <PreviewBar />
      {!empty && <StatusLine vp={vpReady} inter={interReady} />}
    </div>
  );
}

/** The pick tools' pointer chip (pick-chip.ts): what a click does where the pointer is. */
function PickChip() {
  const chip = usePickChip();
  return chip ? <PointerChip {...chip} /> : null;
}
