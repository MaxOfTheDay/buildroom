/**
 * Engraved labels in the viewport: one small mesh per label of a copy, built in the geometry worker
 * (cached by part mesh + label, wrapped onto the part's surface) and drawn at the copy's transform in the label colour.
 */
import * as THREE from 'three/webgpu';
import type { Id, LabelPlacement } from '../core/model/types';
import { VP } from './colors';

export type LabelFetcher = (meshId: Id, spec: { text: string } & LabelPlacement) => Promise<{ positions: Float32Array; indices: Uint32Array } | undefined>;

export class LabelLayer {
  readonly root = new THREE.Group();
  private material = new THREE.MeshStandardMaterial({ color: VP.label, roughness: 0.6, metalness: 0, flatShading: true });
  private geoms = new Map<string, Promise<THREE.BufferGeometry | undefined>>();
  private drawn = new Map<Id, { key: string; mesh?: THREE.Mesh; pending?: THREE.Matrix4 }>();

  constructor(private fetch: LabelFetcher, private onReady: () => void) { this.root.name = 'labels'; }

  private geometry(key: string, meshId: Id, spec: { text: string } & LabelPlacement) {
    let g = this.geoms.get(key);
    if (!g) {
      g = this.fetch(meshId, spec).then((m) => {
        if (!m) return undefined;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
        geo.computeVertexNormals();
        return geo;
      }).catch(() => undefined);
      this.geoms.set(key, g);
    }
    return g;
  }

  /** `items`: every label (id = copy id + slot) with its part mesh id and the copy's current matrix. */
  sync(items: { id: Id; meshId: Id; label: { text: string; placement: LabelPlacement }; matrix: THREE.Matrix4 }[]) {
    const live = new Set(items.map((i) => i.id));
    for (const [id, d] of this.drawn) if (!live.has(id)) { if (d.mesh) this.root.remove(d.mesh); this.drawn.delete(id); }
    for (const it of items) {
      const key = `${it.meshId}|${JSON.stringify(it.label)}`;
      let d = this.drawn.get(it.id);
      if (d && d.key !== key) { if (d.mesh) this.root.remove(d.mesh); d = undefined; }
      if (!d) {
        const entry: { key: string; mesh?: THREE.Mesh; pending?: THREE.Matrix4 } = { key, pending: it.matrix.clone() };
        this.drawn.set(it.id, entry);
        void this.geometry(key, it.meshId, { text: it.label.text, ...it.label.placement }).then((g) => {
          if (!g || this.drawn.get(it.id) !== entry) return;
          const mesh = new THREE.Mesh(g, this.material);
          mesh.matrixAutoUpdate = false;
          mesh.matrix.copy(entry.pending ?? new THREE.Matrix4());
          entry.mesh = mesh;
          this.root.add(mesh);
          this.onReady();
        });
        d = entry;
      }
      if (d.mesh) d.mesh.matrix.copy(it.matrix);
      else d.pending = it.matrix.clone();
    }
  }
}
