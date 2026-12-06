import * as THREE from 'three/webgpu';
import type { Id } from '../core/model/types';
import { scene, type SceneState } from '../core/model/store';
import { effectiveVolume } from '../machines';
import { meshes } from '../geometry/client';
import { instanceBounds } from '../core/model/bounds';
import type { Viewport } from './viewport';
import type { InstanceDraw, PartGpu } from './parts';
import { colourSource } from './view-modes';
import { issuesStore, type IssuesState } from '../core/issues/store';
import { visibility } from '../core/model/visibility';
import { setPreviewHost, type MeshSwap } from '../core/commands/preview';
import { initHeatmaps, setHeatMinWall, gpuVerifier } from './heatmap';
import { LabelLayer } from './labels';
import { VP } from './colors';
import { hover } from '../core/model/hover';
import type { MarkedCopy } from './selection-marks';
import { ensureInWorker, geometryWorker } from '../geometry/client';
import type { InstanceLabel } from '../core/model/types';

const STATUS = { ok: VP.ok, warning: VP.warningTint, error: VP.errorTint };
const FLASH_MS = 900;

const gpuCache = new Map<Id, PartGpu>();
meshes.onRelease((id) => gpuCache.delete(id));
// new detail levels (the full ones after a quick coarse level) replace the buffers: the part is drawn again from them
meshes.onChange((id) => gpuCache.delete(id));
function gpuFor(meshId: Id): PartGpu | undefined {
  let g = gpuCache.get(meshId);
  if (g) return g;
  const b = meshes.buffers(meshId), info = meshes.info(meshId);
  if (!b || !info) return undefined;
  const min = new THREE.Vector3(...info.bounds.min), max = new THREE.Vector3(...info.bounds.max);
  g = { positions: b.positions, lods: b.lods, center: min.clone().add(max).multiplyScalar(0.5), radius: max.distanceTo(min) / 2 };
  gpuCache.set(meshId, g);
  return g;
}

/** Keep the viewport in step with the scene store. Returns an unsubscribe function. */
export function bindViewport(vp: Viewport) {
  let prev: SceneState | undefined;
  let volumeKey = '';
  /** Instance ids whose drawn matrix is overridden by a live preview (gizmo drag). */
  const previews = new Map<Id, THREE.Matrix4>();
  /** Part ids whose mesh is swapped by a command preview (e.g. repair), with triangles to show. */
  let swaps = new Map<Id, MeshSwap>();
  /** Instance transforms shown by a command preview (e.g. auto-nest); a gizmo drag wins over these. */
  let moved = new Map<Id, THREE.Matrix4>();
  /** Labels shown by a command preview, by instance (undefined hides the copy's own label). */
  let previewLabels: Map<Id, InstanceLabel[] | undefined> | undefined;
  const labels = new LabelLayer(async (meshId, spec) => { await ensureInWorker([meshId]); return geometryWorker().labelMesh(meshId, spec); }, () => vp.invalidate());
  vp.scene.add(labels.root);
  const ADDED = VP.added;
  /** Copies an announced command just changed, tinted briefly so the eye finds what moved (off with reduced motion). */
  let flash = new Set<Id>();
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let lastResult: number | undefined;

  const sync = (s: SceneState) => {
    const is = issuesStore.getState();
    const render = colourSource(is.colour).render;
    const issuesMode = render === 'issues';
    vp.parts.heatmap = render === 'heatmap';
    setHeatMinWall(is.minWall);
    vp.parts.look = is.draw;
    let topZ = 0;
    const worst = new Map<Id, 'warning' | 'error'>();
    const highlights = new Map<Id, Uint32Array | undefined>();
    if (issuesMode) {
      const tris = new Map<Id, Uint32Array[]>();
      for (const i of is.issues) {
        if (!i.partId) continue;
        if (i.severity === 'error' || (i.severity === 'warning' && worst.get(i.partId) !== 'error')) worst.set(i.partId, i.severity === 'error' ? 'error' : 'warning');
        const t = i.location?.triangles;
        if (t?.length && (!is.focused || is.focused === i.id)) tris.set(i.partId, [...(tris.get(i.partId) ?? []), t]);
      }
      for (const [pid, list] of tris) highlights.set(pid, list.length === 1 ? list[0] : mergeCached(pid, list));
      for (const pid of mergeCache.keys()) if (!tris.has(pid)) mergeCache.delete(pid);
    } else if (is.focused && render !== 'heatmap') {
      // a focused issue marks its area in any colour mode; the person's Colour by stays as chosen
      const f = is.issues.find((i) => i.id === is.focused);
      if (f?.partId && f.location?.triangles?.length) highlights.set(f.partId, f.location.triangles);
    }
    const vol = effectiveVolume(s.machine, s.build.machineOverrides.buildVolume);
    const key = JSON.stringify([vol.min, vol.max, vol.known, vol.shape]);
    if (key !== volumeKey) { volumeKey = key; vp.setVolume(vol); }
    const sel = new Set(s.selection);
    const hidden = visibility.getState().hidden;
    const primary = s.selection[s.selection.length - 1];
    const marked: MarkedCopy[] = [];
    const byPart = new Map<Id, InstanceDraw[]>();
    for (const inst of Object.values(s.build.instances)) {
      const part = s.build.parts[inst.partId];
      if (!part) continue;
      const matrix = previews.get(inst.id) ?? moved.get(inst.id) ?? new THREE.Matrix4().fromArray(inst.transform);
      const b = instanceBounds(meshes.info(part.meshId), new Float32Array(matrix.elements));
      if (b) topZ = Math.max(topZ, b.max[2]);
      const info = meshes.info(part.meshId);
      // box and footprint only while a drag moves the selection: then size and plate position are what you judge
      if (sel.has(inst.id) && info && previews.size && !hidden.has(inst.id)) marked.push({ local: info.bounds, matrix, primary: inst.id === primary });
      const list = byPart.get(part.id) ?? [];
      list.push({ id: inst.id, matrix, selected: sel.has(inst.id), active: inst.id === primary && sel.size > 1, hidden: hidden.has(inst.id),
        tint: flash.has(inst.id) ? VP.added : issuesMode ? STATUS[worst.get(part.id) ?? 'ok'] : undefined });
      byPart.set(part.id, list);
    }
    const colors = new Map<Id, string>();
    // a preview of some parts: the issue areas of the parts it leaves alone step back with them (no red hatch on a
    // part the repair doesn't reach)
    if (swaps.size || moved.size) {
      const touched = new Set<Id>(swaps.keys());
      for (const id of moved.keys()) { const p = s.build.instances[id]?.partId; if (p) touched.add(p); }
      for (const pid of highlights.keys()) if (!touched.has(pid)) highlights.delete(pid);
    }
    for (const [pid, sw] of swaps) { highlights.set(pid, sw.highlight); colors.set(pid, ADDED); }
    vp.parts.setHeightColour(render === 'height' ? Math.max(topZ, 1) : undefined);
    vp.parts.sync(Object.values(s.build.parts).map((p) => ({ key: p.id, meshId: swaps.get(p.id)?.meshId ?? p.meshId, instances: byPart.get(p.id) ?? [] })), gpuFor);
    vp.parts.setHighlights(highlights, colors);
    // a preview of some copies (a repair, a nest of named copies): the copies it leaves alone step back, so what
    // changes stands out (fix buttons rule 6). Nothing steps back while no preview moves or reshapes anything.
    const dim = new Set<Id>();
    if (swaps.size || moved.size) for (const i of Object.values(s.build.instances)) if (!moved.has(i.id) && !swaps.has(i.partId)) dim.add(i.id);
    vp.parts.setDimmed(dim);
    vp.marks.update(marked);
    syncHover(s);
    const labelled: Parameters<typeof labels.sync>[0] = [];
    for (const inst of Object.values(s.build.instances)) {
      const list = previewLabels?.has(inst.id) ? previewLabels.get(inst.id) : inst.labels;
      const part = s.build.parts[inst.partId];
      if (!list?.length || !part || hidden.has(inst.id)) continue;
      const matrix = previews.get(inst.id) ?? moved.get(inst.id) ?? new THREE.Matrix4().fromArray(inst.transform);
      list.forEach((label, k) => labelled.push({ id: `${inst.id}#${k}`, meshId: part.meshId, label, matrix }));
    }
    labels.sync(labelled);
    vp.invalidate();
  };

  /** Hovered copies: the one under the pointer, every copy of the part hovered in the parts list, or a pointed-at fix's targets. */
  const syncHover = (s: SceneState) => {
    const h = hover.getState();
    const ids = new Set<Id>(h.instance && s.build.instances[h.instance] ? [h.instance] : []);
    if (h.part) for (const i of Object.values(s.build.instances)) if (i.partId === h.part) ids.add(i.id);
    for (const id of h.targets ?? []) if (s.build.instances[id]) ids.add(id);
    for (const id of visibility.getState().hidden) ids.delete(id); // nothing marks what is hidden
    vp.parts.setHover(ids);
    // one copy of a part picked: its other copies get the faintest outline, since shape tools change them too
    const sel = new Set(s.selection);
    const parts = new Set(s.selection.map((id) => s.build.instances[id]?.partId).filter(Boolean));
    const sib = new Set<Id>();
    for (const i of Object.values(s.build.instances)) if (parts.has(i.partId) && !sel.has(i.id) && !visibility.getState().hidden.has(i.id)) sib.add(i.id);
    vp.parts.setSiblings(sib);
  };
  const unHover = hover.subscribe(() => syncHover(scene.getState()));

  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const unsub = scene.subscribe((s) => {
    const r = s.result;
    const fresh = r && r.id !== lastResult;
    if (fresh) {
      lastResult = r.id;
      if (!reduced() && r.instances.length) {
        flash = new Set(r.instances);
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => { flash = new Set(); sync(scene.getState()); }, FLASH_MS);
      }
    }
    if (!fresh && prev && s.build === prev.build && s.selection === prev.selection && s.machine === prev.machine) return;
    prev = s;
    sync(s);
  });
  const unMesh = meshes.onChange(() => sync(scene.getState()));
  let prevIs: IssuesState | undefined;
  const unIssues = issuesStore.subscribe((is) => {
    if (prevIs && is.draw === prevIs.draw && is.colour === prevIs.colour && is.version === prevIs.version && is.focused === prevIs.focused) return;
    prevIs = is;
    sync(scene.getState());
  });
  const unVis = visibility.subscribe(() => sync(scene.getState()));
  sync(scene.getState());
  const unHeat = initHeatmaps(() => vp.invalidate(), gpuVerifier(vp.renderer, vp.camera));
  setPreviewHost({
    swapMeshes(m) {
      swaps = m;
      sync(scene.getState());
      return () => { if (swaps === m) { swaps = new Map(); sync(scene.getState()); } };
    },
    showLabels(l) {
      previewLabels = l;
      sync(scene.getState());
      return () => { if (previewLabels === l) { previewLabels = undefined; sync(scene.getState()); } };
    },
    moveInstances(t) {
      const m = new Map([...t].map(([id, a]) => [id, new THREE.Matrix4().fromArray(Array.from(a))]));
      moved = m;
      sync(scene.getState());
      return () => { if (moved === m) { moved = new Map(); sync(scene.getState()); } };
    },
  });
  return {
    unbind() { clearTimeout(flashTimer); unsub(); unMesh(); unIssues(); unHover(); unVis(); unHeat(); setPreviewHost(undefined); vp.scene.remove(labels.root); },
    setPreview(m: Map<Id, THREE.Matrix4> | undefined) {
      previews.clear();
      if (m) for (const [k, v] of m) previews.set(k, v);
      sync(scene.getState());
    },
  };
}

/** Concatenated triangle lists, cached by identity so overlays are not rebuilt on every sync; parts without highlights drop out. */
const mergeCache = new Map<Id, { parts: Uint32Array[]; merged: Uint32Array }>();
function mergeCached(key: Id, list: Uint32Array[]) {
  const c = mergeCache.get(key);
  if (c && c.parts.length === list.length && c.parts.every((p, i) => p === list[i])) return c.merged;
  const merged = new Uint32Array(list.reduce((n, l) => n + l.length, 0));
  let o = 0;
  for (const l of list) { merged.set(l, o); o += l.length; }
  mergeCache.set(key, { parts: list, merged });
  return merged;
}
