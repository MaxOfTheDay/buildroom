import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Id, Vec3 } from '../core/model/types';
import { run, scene, select } from '../core/model/store';
import type { Interaction } from '../viewport/interaction';

/** A face under the pointer: the copy and the face's normal in part space. */
export interface FaceHit { id: Id; normal: Vec3 }

/**
 * Lay flat: put a face of the part down. Either pick a face (the next click on a part chooses it, Esc cancels) or
 * use the face that was right-clicked (the menu offers "Lay flat on this face"). The clicked face goes down on every
 * selected copy of that part, each turned about its own centre, its bottom kept where it was.
 */
export const layFlatStore = createStore<{ picking: boolean; menuFace?: FaceHit }>()(() => ({ picking: false }));
export const useLayFlat = <T>(f: (s: { picking: boolean; menuFace?: FaceHit }) => T) => useStore(layFlatStore, f);

export const startFacePick = () => layFlatStore.setState({ picking: true });
export const stopFacePick = () => { if (layFlatStore.getState().picking) layFlatStore.setState({ picking: false }); };
/** The face under a right-click, for the menu it opens (undefined when the menu closes or opens elsewhere). */
export const setMenuFace = (menuFace?: FaceHit) => layFlatStore.setState({ menuFace });

/** Lays the face down on the clicked copy and on every selected copy of the same part. */
export function layFlatOn(hit: FaceHit): Promise<boolean> {
  const s = scene.getState();
  const partId = s.build.instances[hit.id]?.partId;
  if (!partId) return Promise.resolve(false);
  const same = s.selection.filter((id) => s.build.instances[id]?.partId === partId);
  const ids = same.includes(hit.id) ? same : [hit.id];
  if (!s.selection.includes(hit.id)) select([hit.id]);
  return run('instances.layFlat', { ids, localNormal: hit.normal });
}

/** While picking, a click on a part lays that face down (a click on empty space keeps picking). */
export function bindFacePick(inter: Interaction, el: HTMLElement): () => void {
  let remove: (() => void) | undefined;
  const apply = (picking: boolean) => {
    el.toggleAttribute('data-face-pick', picking);
    remove?.(); remove = undefined;
    if (picking) remove = inter.addClickOverride((x, y) => {
      const hit = inter.pickFace(x, y);
      if (!hit) return true;
      stopFacePick();
      void layFlatOn(hit);
      return true;
    });
  };
  apply(layFlatStore.getState().picking);
  const off = layFlatStore.subscribe((s, p) => { if (s.picking !== p.picking) apply(s.picking); });
  // picking belongs to a selection and a stage: it ends with either
  let prev = scene.getState();
  const offScene = scene.subscribe((s) => {
    if (s.stage !== prev.stage || (prev.selection.length && !s.selection.length)) stopFacePick();
    prev = s;
  });
  return () => { off(); offScene(); apply(false); stopFacePick(); };
}
