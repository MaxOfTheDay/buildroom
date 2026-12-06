import { useEffect, useRef, useState } from 'react';
import { LengthField } from './LengthField';
import * as THREE from 'three/webgpu';
import { ArrowLeftRight, X } from 'lucide-react';
import { useScene } from '../core/model/store';
import { IconButton, Toolbar } from '../ui/components/icon-button';
import { Kbd } from '../ui/components/kbd';
import { Icon } from '../ui/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { AXIS_COLOR, SECTION_AXES, SectionPlanes, sectionClip, sectionFrame, sectionHandleCandidates, type SectionAxis } from '../viewport/section';
import { HANDLE_INSET, reachableSpot, type Rect } from '../viewport/handles';
import { useStats } from '../core/place/stats';
import { effectiveVolume } from '../machines';
import type { Viewport } from '../viewport/viewport';
import type { Interaction } from '../viewport/interaction';
import { startDrag } from '../ui/pointer-drag';
import { PlaneHandle } from '../ui/components/plane-handle';
import { cutReadout, probeStore, sectionStore, setPlane, setSectionMode, toggleSection, useSection } from './section';
import { addShortcut } from './shortcuts';
import { getAction, useActionContext } from './actions';
import { ActionButton } from './PartStrip';

const K = { x: 0, y: 1, z: 2 } as const;
/** Viewport controls a plane handle must not sit under (its tag would hide behind them). */
const KEEP_CLEAR = '.vp-cube, .vp-camera, .vp-top-right, .vp-dims, .vp-metrics';
/** The tag's reach to the right of the knob, and half its height, in pixels. */
const TAG_REACH = { plain: 80, detail: 220, half: 14 };
function keepClear(container: HTMLElement): Rect[] {
  const o = container.getBoundingClientRect();
  return [...container.querySelectorAll(KEEP_CLEAR)].map((el) => { const r = el.getBoundingClientRect(); return { left: r.left - o.left, top: r.top - o.top, right: r.right - o.left, bottom: r.bottom - o.top }; });
}
const fmt = (v: number) => v.toFixed(1);

/**
 * The fixed keyboard equivalent of a plane handle: ↑/↓ on the plane's chip in the strip (←/→ move between
 * the strip's buttons) or any arrow on the focused knob moves the plane 1 mm, 10 mm with Shift.
 */
function nudgePlane(a: SectionAxis, e: React.KeyboardEvent, horizontalToo = false): boolean {
  const up = e.key === 'ArrowUp' || (horizontalToo && e.key === 'ArrowRight');
  const down = e.key === 'ArrowDown' || (horizontalToo && e.key === 'ArrowLeft');
  if (!up && !down) return false;
  const step = e.shiftKey ? 10 : 1;
  const pos = sectionStore.getState().axes[a].pos;
  setPlane(a, { pos: Math.round((pos + (up ? step : -step)) * 10) / 10 });
  return true;
}

/** Keeps the viewport's clipping and plane quads in step with the section state. */
export function useSectionBinding(vp?: Viewport, inter?: Interaction) {
  const build = useScene((s) => s.build);
  const machine = useScene((s) => s.machine);
  useEffect(() => {
    if (!vp || !inter) return;
    const planes = new SectionPlanes();
    vp.scene.add(planes.root);
    const apply = () => {
      const s = sectionStore.getState();
      vp.parts.setSection(s.open ? sectionClip(s) : undefined);
      const frame = sectionFrame(vp.volumeBounds(), inter.allBox());
      planes.update(s.open ? s : undefined, frame);
      // the graph's hovered height, unless the Z cut already sits there
      const z = probeStore.getState().z;
      planes.updateProbe(z !== undefined && !(s.open && s.axes.z.on && Math.abs(s.axes.z.pos - z) < 0.05) ? z : undefined, frame);
      vp.invalidate();
    };
    apply();
    const off = sectionStore.subscribe(apply);
    const offProbe = probeStore.subscribe(apply);
    const offKey = addShortcut((e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 's') return false;
      const b = inter.allBox();
      toggleSection(b.isEmpty() ? undefined : b.getCenter(new THREE.Vector3()).toArray() as [number, number, number]);
      return true;
    });
    return () => { off(); offProbe(); offKey(); vp.scene.remove(planes.root); planes.dispose(); vp.parts.setSection(undefined); };
  }, [vp, inter]);
  // the plane outlines follow the volume and the parts
  useEffect(() => { if (vp && inter) { const s = sectionStore.getState(); if (s.open) sectionStore.setState({}); } }, [build, machine, vp, inter]);
}

/** Toggle for the view cluster: opens the section with the planes through the middle of the parts. */
export function SectionToggle({ inter }: { inter?: Interaction }) {
  const open = useSection((s) => s.open);
  return (
    <IconButton surface="viewport" label="Section view" keys="S" pressed={open}
      onClick={() => { const b = inter?.allBox(); toggleSection(b && !b.isEmpty() ? b.getCenter(new THREE.Vector3()).toArray() as [number, number, number] : undefined); }}
      icon={<Icon name="section" />} />
  );
}

/** The slim strip under the view cluster while the section is on: axis chips, cut away or slice, close. */
export function SectionStrip() {
  const s = useSection((st) => st);
  const actions = useActionContext();
  if (!s.open) return null;
  return (
    <Toolbar surface="viewport" label="Section" className="vp-section">
      {SECTION_AXES.map((a) => {
        const p = s.axes[a];
        return (
          <span key={a} className={`vp-axis-chip${p.on ? ' on' : ''}`} style={{ '--axis': AXIS_COLOR[a] } as React.CSSProperties}>
            <Tip text={p.on ? `Turn off the ${a.toUpperCase()} plane (↑ ↓ move it)` : s.mode === 'slice' ? `Slice across ${a.toUpperCase()}` : `Cut along ${a.toUpperCase()}`}>
              <button aria-pressed={p.on} aria-label={`${a.toUpperCase()} plane`} onClick={() => setPlane(a, { on: !p.on })}
                onKeyDown={(e) => { if (p.on && nudgePlane(a, e)) { e.preventDefault(); e.stopPropagation(); } }}>{a.toUpperCase()}</button>
            </Tip>
            {p.on && s.mode !== 'slice' && (
              <Tip text="Hide the other side">
                <button aria-label={`Flip the ${a.toUpperCase()} plane`} aria-pressed={p.flip} onClick={() => setPlane(a, { flip: !p.flip })}><ArrowLeftRight /></button>
              </Tip>
            )}
          </span>
        );
      })}
      <span className="vp-sep" aria-hidden="true" />
      <div role="radiogroup" aria-label="Section mode" className="flex gap-0.5">
        <IconButton surface="viewport" checked={s.mode === 'cut'} label="Cut away" detail="(every plane hides its side)" onClick={() => setSectionMode('cut')}
          icon={<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 12h8v8" fill="currentColor" fillOpacity=".5" /></svg>} />
        <IconButton surface="viewport" checked={s.mode === 'corner'} label="Corner cut-away" detail="(only where the planes meet)" onClick={() => setSectionMode('corner')}
          icon={<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 4h8v8h8v8H4z" fill="currentColor" fillOpacity=".5" /></svg>} />
        <IconButton surface="viewport" checked={s.mode === 'slice'} label="Slice" detail="(show a thin slab only)" onClick={() => setSectionMode('slice')}
          icon={<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="2.5 2" /><rect x="4" y="10" width="16" height="4" fill="currentColor" fillOpacity=".6" /></svg>} />
      </div>
      <ActionButton action={getAction('view.layer')} c={actions} surface="viewport" tooltipSide="bottom" />
      {s.mode === 'slice' && <LengthField label="Slice thickness" className="w-20" value={s.thickness} digits={1} step={0.5} min={0.1} max={100} onCommit={(v) => sectionStore.setState({ thickness: v })} />}
      <span className="vp-sep" aria-hidden="true" />
      <IconButton surface="viewport" label="Section off" keys="S" icon={<X />} onClick={() => sectionStore.setState({ open: false })} />
    </Toolbar>
  );
}

/**
 * A round handle in the axis colour on each active plane, with its position. Drag along the axis as it runs on
 * screen; click the number to type one.
 */
export function SectionHandles({ vp, inter }: { vp: Viewport; inter: Interaction }) {
  const s = useSection((st) => st);
  const build = useScene((st) => st.build);
  const machine = useScene((st) => st.machine);
  const cs = useStats((st) => st.crossSection);
  const vol = effectiveVolume(machine, build.machineOverrides.buildVolume);
  const plate = vol.known ? (vol.shape === 'cylinder' ? Math.PI * (vol.size.x / 2) ** 2 : vol.size.x * vol.size.y) : 0;
  const cut = s.open && s.axes.z.on ? cutReadout(cs, build, plate, s.axes.z.pos) : undefined;
  const cutDetail = cut && `${cut.area}${cut.parts.length ? ` · ${cut.parts.length === 1 ? '1 part' : `${cut.parts.length} parts`}` : ''}`;
  const [spots, setSpots] = useState<{ a: SectionAxis; x: number; y: number; pinned: boolean; flip: boolean; dir: [number, number] }[]>([]);

  useEffect(() => {
    if (!s.open) { setSpots([]); return; }
    const box = inter.allBox();
    if (box.isEmpty()) { setSpots([]); return; }
    const update = () => {
      const w = vp.container.clientWidth, h = vp.container.clientHeight;
      const frame = sectionFrame(vp.volumeBounds(), box);
      const toScreen = (p: THREE.Vector3) => { const v = p.clone().project(vp.camera); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, behind: v.z > 1 }; };
      setSpots(SECTION_AXES.filter((a) => s.axes[a].on).flatMap((a) => {
        // the handle stays on screen: the first plane corner that is visible, else pinned to the nearest edge
        const cands = sectionHandleCandidates(a, frame, s.axes[a].pos);
        const reach = a === 'z' && cutDetail ? TAG_REACH.detail : TAG_REACH.plain;
        const spot = reachableSpot(cands.map(toScreen), w, h, HANDLE_INSET, { right: reach, half: TAG_REACH.half, avoid: keepClear(vp.container) });
        if (!spot) return [];
        const p = cands[spot.index];
        const p1 = toScreen(p), q = p.clone(); q.setComponent(K[a], s.axes[a].pos + 10);
        const p2 = toScreen(q);
        return [{ a, x: spot.x, y: spot.y, pinned: spot.pinned, flip: !!spot.flip, dir: [(p2.x - p1.x) / 10, (p2.y - p1.y) / 10] as [number, number] }]; // screen pixels per mm
      }));
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [s, build, machine, vp, inter, cutDetail]);

  const onDown = (e: React.PointerEvent, spot: (typeof spots)[number]) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const { a, dir } = spot, p0 = s.axes[a].pos;
    const len2 = dir[0] ** 2 + dir[1] ** 2;
    if (len2 < 1e-6) return;
    startDrag(e, {
      cursor: 'grabbing',
      move: ({ dx, dy }) => setPlane(a, { pos: Math.round((p0 + (dx * dir[0] + dy * dir[1]) / len2) * 10) / 10 }),
      end: ({ cancelled }) => { if (cancelled) setPlane(a, { pos: p0 }); },
    });
  };

  return <>{spots.map((sp) => (
    <PlaneHandle key={sp.a} x={sp.x} y={sp.y} pinned={sp.pinned} flip={sp.flip} color={AXIS_COLOR[sp.a]} axis={sp.a.toUpperCase()} value={fmt(s.axes[sp.a].pos)}
      detail={sp.a === 'z' ? cutDetail : undefined} tip={sp.a === 'z' && cut?.parts.length ? `Cuts ${cut.parts.join(', ')}` : undefined}
      label={`${sp.a.toUpperCase()} plane position`} now={s.axes[sp.a].pos} onPress={(e) => onDown(e, sp)}
      onKey={(e) => { if (nudgePlane(sp.a, e, true)) { e.preventDefault(); e.stopPropagation(); } }}
      editor={(done) => <PlaneTagField label={`${sp.a.toUpperCase()} plane position`} value={s.axes[sp.a].pos} onCommit={(v) => setPlane(sp.a, { pos: v })} done={done} />} />
  ))}</>;
}

/** A plane handle's typed position (Section view, Cut): focused on open, closes on commit or when focus leaves. */
export function PlaneTagField({ label, value, min, max, onCommit, done }: { label: string; value: number; min?: number; max?: number; onCommit(v: number): void; done(): void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { const i = ref.current?.querySelector('input'); i?.focus(); i?.select(); }, []);
  return (
    <span ref={ref} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) done(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } }}>
      <LengthField label={label} className="w-24" value={value} digits={1} min={min} max={max}
        onCommit={(v) => { onCommit(v); done(); }} />
    </span>
  );
}

function Tip({ text, k, children }: { text: string; k?: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom">{text}{k && <Kbd>{k}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}
