import { useEffect, useRef, useState } from 'react';
import { PlaneHandle } from '../ui/components/plane-handle';
import * as THREE from 'three/webgpu';
import type { Viewport } from '../viewport/viewport';
import { reachableSpot } from '../viewport/handles';
import { AXIS_COLOR } from '../viewport/section';
import { startDrag } from '../ui/pointer-drag';
import { fmtLength, fmtLengths } from '../core/units';
import { PointerChip } from '../ui/components/pointer-chip';
import { scene } from '../core/model/store';
import { meshes } from '../geometry/client';
import { instanceBounds } from '../core/model/bounds';
import { useSettings } from '../core/settings';
import { PlaneTagField } from './SectionView';
import { cutCorners, dragCutTo, setCutHot, snapCut, toWorld, toolMarks, useToolMarks, type CutMark } from './tool-marks';

/** While dragging, the cut is previewed once the pointer rests this long (the plane itself follows at once). */
const REST_MS = 250;
/** Within this many pixels of the part's middle, the plane snaps to it. */
const MIDDLE_PX = 6;

/**
 * The Cut tool's handle over the view, like Section view's: a knob in the build axis's colour on the plane's edge and
 * a tag with its position. Drag along the axis as it runs on screen (1 mm steps, Shift 0.1 mm, snaps to the middle);
 * click the tag to type. Hovering or dragging the knob brightens the plane; Esc during a drag puts it back.
 */
export function CutHandle({ vp }: { vp: Viewport }) {
  useSettings((s) => s.displayUnits);
  const cut = useToolMarks((s) => s.cut);
  const [spot, setSpot] = useState<{ x: number; y: number; pinned: boolean; dir: [number, number] }>();
  const rest = useRef(0);

  useEffect(() => {
    const update = () => {
      if (!cut) { setSpot(undefined); return; }
      const w = vp.container.clientWidth, h = vp.container.clientHeight;
      const toScreen = (p: readonly number[]) => { const v = new THREE.Vector3(p[0], p[1], p[2]).project(vp.camera); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, behind: v.z > 1 }; };
      const corners = cutCorners(cut, cut.at);
      // the knob sits on the plane's edge: corners first, then the middle of each edge
      const part = [corners[1], corners[2], corners[0], corners[3], ...corners.map((c, k) => { const d = corners[(k + 1) % 4]; return c.map((v, i) => (v + d[i]) / 2); })];
      const world = part.map((p) => toWorld(cut.transform, p));
      const s = reachableSpot(world.map(toScreen), w, h);
      if (!s) { setSpot(undefined); return; }
      // screen pixels per millimetre of `at`: the same point moved 10 mm along the cut
      const ahead = part[s.index].slice();
      ahead[cut.partAxis] += cut.flip ? -10 : 10;
      const p1 = toScreen(world[s.index]), p2 = toScreen(toWorld(cut.transform, ahead));
      setSpot({ x: s.x, y: s.y, pinned: s.pinned, dir: [(p2.x - p1.x) / 10, (p2.y - p1.y) / 10] });
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [cut, vp]);
  useEffect(() => () => { clearTimeout(rest.current); setCutHot(false); }, []);
  if (!cut || !spot) return null;

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start: CutMark = cut, at0 = cut.at, [dx0, dy0] = spot.dir;
    const len2 = dx0 ** 2 + dy0 ** 2;
    if (len2 < 1e-6) return;
    const middleTol = MIDDLE_PX / Math.sqrt(len2); // pixels → mm
    setCutHot(true);
    let last = at0;
    startDrag(e, {
      cursor: 'grabbing',
      move: ({ dx, dy, event }) => {
        last = snapCut(at0 + (dx * dx0 + dy * dy0) / len2, start.size, event.shiftKey, middleTol);
        dragCutTo(last);
        clearTimeout(rest.current);
        rest.current = window.setTimeout(() => start.commit(last), REST_MS);
      },
      end: ({ cancelled }) => {
        clearTimeout(rest.current);
        setCutHot(false);
        if (cancelled) { dragCutTo(at0); start.commit(at0); return; }
        if (last !== at0) start.commit(last);
      },
    });
  };
  const label = `${cut.axis.toUpperCase()} cut plane position`;
  return (
    <PlaneHandle data-cut-handle x={spot.x} y={spot.y} pinned={spot.pinned} color={AXIS_COLOR[cut.axis]} axis={cut.axis.toUpperCase()} value={fmtLength(cut.at, 1)}
      label={label} now={cut.at} min={0} max={cut.size} onPress={onDown} onHot={setCutHot}
      onKey={(e) => {
        const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        e.preventDefault(); e.stopPropagation();
        const c = toolMarks.getState().cut;
        if (c) c.commit(snapCut(c.at + d * (e.shiftKey ? 10 : 1), c.size, false));
      }}
      editor={(done) => <PlaneTagField label={label} value={cut.at} min={0} max={cut.size} onCommit={(v) => cut.commit(v)} done={done} />} />
  );
}

/**
 * Scale part's size before and after, next to the copy the tool speaks for while the preview is on: "Now 52 × 52 × 35
 * mm → 72.8 × 72.8 × 49 mm", at the top corner of the copy's box before the change (the view draws those boxes).
 */
export function ScaleTrace({ vp }: { vp: Viewport }) {
  useSettings((s) => s.displayUnits);
  const mark = useToolMarks((s) => s.scale);
  const [spot, setSpot] = useState<{ x: number; y: number }>();
  useEffect(() => {
    const update = () => {
      if (!mark?.now || !mark.after) { setSpot(undefined); return; }
      const s = scene.getState();
      const id = s.selection.find((i) => mark.partIds.includes(s.build.instances[i]?.partId ?? ''));
      const inst = id ? s.build.instances[id] : undefined;
      const box = inst && instanceBounds(meshes.info(s.build.parts[inst.partId]?.meshId), inst.transform);
      if (!box) { setSpot(undefined); return; }
      const w = vp.container.clientWidth, h = vp.container.clientHeight;
      // the box's top corners, the highest on screen first (the chip hangs below-right of it, or left near the edge)
      const pts = [0, 1, 2, 3].map((k) => new THREE.Vector3(k & 1 ? box.max[0] : box.min[0], k & 2 ? box.max[1] : box.min[1], box.max[2]).project(vp.camera))
        .map((v) => ({ x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, behind: v.z > 1 })).sort((a, b) => a.y - b.y);
      const at = reachableSpot(pts, w, h);
      // pinned = the copy is out of view: the tool panel says so and offers Show; a chip at the edge would point nowhere
      setSpot(at && !at.pinned ? { x: at.x, y: at.y } : undefined);
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [mark, vp]);
  if (!mark?.now || !mark.after || !spot) return null;
  return <PointerChip x={spot.x} y={spot.y} text={`Now ${fmtLengths(mark.now).replace(/ \S+$/, '')}`} detail={`→ ${fmtLengths(mark.after)}`} />;
}
