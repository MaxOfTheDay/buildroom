import { useEffect, useRef, useState } from 'react';
import { LengthField } from './LengthField';
import * as THREE from 'three/webgpu';
import { ArrowLeftRight, X } from 'lucide-react';
import { useScene } from '../core/model/store';
import { IconButton, Toolbar } from '../ui/components/icon-button';
import { Kbd } from '../ui/components/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { AXIS_COLOR, SECTION_AXES, SectionPlanes, sectionClip, sectionFrame, sectionHandleCandidates, type SectionAxis } from '../viewport/section';
import { reachableSpot } from '../viewport/handles';
import type { Viewport } from '../viewport/viewport';
import type { Interaction } from '../viewport/interaction';
import { startDrag } from '../ui/pointer-drag';
import { probeStore, sectionStore, setPlane, setSectionMode, toggleSection, useSection } from './section';
import { addShortcut } from './shortcuts';

const K = { x: 0, y: 1, z: 2 } as const;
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
      icon={<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2 21 7v5l-9 5-9-5V7z" /><path d="M3 12l9 5 9-5" /><path d="M2 14.5 12 20l10-5.5" strokeDasharray="2 2" />
      </svg>} />
  );
}

/** The slim strip under the view cluster while the section is on: axis chips, cut away or slice, close. */
export function SectionStrip() {
  const s = useSection((st) => st);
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
  const [spots, setSpots] = useState<{ a: SectionAxis; x: number; y: number; pinned: boolean; dir: [number, number] }[]>([]);
  const [editing, setEditing] = useState<SectionAxis>();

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
        const spot = reachableSpot(cands.map(toScreen), w, h);
        if (!spot) return [];
        const p = cands[spot.index];
        const p1 = toScreen(p), q = p.clone(); q.setComponent(K[a], s.axes[a].pos + 10);
        const p2 = toScreen(q);
        return [{ a, x: spot.x, y: spot.y, pinned: spot.pinned, dir: [(p2.x - p1.x) / 10, (p2.y - p1.y) / 10] as [number, number] }]; // screen pixels per mm
      }));
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [s, build, machine, vp, inter]);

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
    <div key={sp.a} className={`vp-plane-handle${sp.pinned ? ' pinned' : ''}`} style={{ left: sp.x, top: sp.y, '--axis': AXIS_COLOR[sp.a] } as React.CSSProperties}>
      <span role="slider" tabIndex={0} aria-label={`${sp.a.toUpperCase()} plane position`} aria-valuenow={s.axes[sp.a].pos} className="knob"
        onPointerDown={(e) => onDown(e, sp)}
        onKeyDown={(e) => { if (nudgePlane(sp.a, e, true)) { e.preventDefault(); e.stopPropagation(); } }} />
      {editing === sp.a
        ? <EditPos a={sp.a} value={s.axes[sp.a].pos} done={() => setEditing(undefined)} />
        : <button className="tag" title="Type a position" onClick={() => setEditing(sp.a)}><b>{sp.a.toUpperCase()}</b> {fmt(s.axes[sp.a].pos)}</button>}
    </div>
  ))}</>;
}

/** The typed position: focused on open, closes on commit or when focus leaves. */
function EditPos({ a, value, done }: { a: SectionAxis; value: number; done(): void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { const i = ref.current?.querySelector('input'); i?.focus(); i?.select(); }, []);
  return (
    <span ref={ref} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) done(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } }}>
      <LengthField label={`${a.toUpperCase()} plane position`} className="w-24" value={value} digits={1}
        onCommit={(v) => { setPlane(a, { pos: v }); done(); }} />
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
