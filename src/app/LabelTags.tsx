import { useEffect, useState } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import * as THREE from 'three/webgpu';
import { useScene } from '../core/model/store';
import { useVisibility } from '../core/model/visibility';
import { instanceBounds } from '../core/model/bounds';
import type { Id } from '../core/model/types';
import { meshes } from '../geometry/client';
import type { Viewport } from '../viewport/viewport';
import { followAnchors, type Spot } from '../viewport/anchors';
import { labelSpotStore } from './label-spot';

const MAX = 200;

/** The text each copy will get, published by the Label panel while it is open (empty = no tags). */
export const labelTagStore = createStore<{ tags: Record<Id, string> }>()(() => ({ tags: {} }));
export const setLabelTags = (tags: Record<Id, string>) => {
  const cur = labelTagStore.getState().tags;
  const a = Object.keys(cur), b = Object.keys(tags);
  if (a.length === b.length && b.every((k) => cur[k] === tags[k])) return;
  labelTagStore.setState({ tags });
};

/**
 * While Label is open with several copies, a tag over each copy says the text it gets, so the numbering can be
 * read on the plate rather than worked out from the panel. Pinned at the label's spot when there is one, else
 * over the copy.
 */
export function LabelTags({ vp }: { vp: Viewport }) {
  const tags = useStore(labelTagStore, (s) => s.tags);
  const spots = useStore(labelSpotStore, (s) => s.spots);
  const build = useScene((s) => s.build);
  const hidden = useVisibility((s) => s.hidden);
  const [shown, setShown] = useState<Spot[]>([]);
  useEffect(() => {
    const ids = Object.keys(tags).filter((id) => build.instances[id] && !hidden.has(id)).slice(0, MAX);
    const anchors = ids.length < 2 ? [] : ids.flatMap((id) => {
      const inst = build.instances[id];
      const at = spots[inst.partId]?.point;
      if (at) return [{ id, p: new THREE.Vector3(...at).applyMatrix4(new THREE.Matrix4().fromArray(inst.transform)) }];
      const b = instanceBounds(meshes.info(build.parts[inst.partId]?.meshId), inst.transform);
      return b ? [{ id, p: new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]) }] : [];
    });
    return followAnchors(vp, anchors, setShown);
  }, [tags, spots, build, hidden, vp]);
  return <>{shown.map((s) => <span key={s.id} className="vp-label-tag" style={{ left: s.x, top: s.y }} aria-hidden="true">{tags[s.id]}</span>)}</>;
}
