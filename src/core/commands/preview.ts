/**
 * Preview before commit (CLAUDE.md §1.3): a command's preview() draws ghost results through
 * the preview host (the viewport registers itself); Apply runs the command, Cancel disposes.
 */
import type { Id, InstanceLabel, PreviewHandle } from '../model/types';
import { scene, context, run, onNewSession } from '../model/store';
import { getCommand } from './registry';
import { createStore } from 'zustand/vanilla';

export interface MeshSwap { meshId: Id; highlight?: Uint32Array }
export interface PreviewHost {
  swapMeshes(byPart: Map<Id, MeshSwap>): () => void;
  /** Draw instances at other transforms (column-major) until the returned function is called. */
  moveInstances(transforms: Map<Id, ArrayLike<number>>): () => void;
  /** Draw these labels instead of the copies' own (undefined = none) until the returned function is called. */
  showLabels(labels: Map<Id, InstanceLabel[] | undefined>): () => void;
}

let host: PreviewHost | undefined;
export const setPreviewHost = (h: PreviewHost | undefined) => { host = h; };

/**
 * What the preview on screen changes, so the view can tell when it happens out of sight (Show, F): copies drawn at
 * other transforms, parts drawn with another mesh. Recorded as the preview draws them, cleared with them.
 */
export interface PreviewTargets { moved: Map<Id, ArrayLike<number>>; swapped: Map<Id, Id> }
export const previewTargets = createStore<PreviewTargets>()(() => ({ moved: new Map(), swapped: new Map() }));
const forget = <K, V>(key: 'moved' | 'swapped', m: Map<K, V>) => () => {
  const cur = previewTargets.getState()[key] as unknown as Map<K, V>;
  if (cur === m) previewTargets.setState({ [key]: new Map() });
};

export const previewHost = (): PreviewHost => {
  const h = host ?? { swapMeshes: () => () => {}, moveInstances: () => () => {}, showLabels: () => () => {} };
  return {
    swapMeshes(byPart) {
      const m = new Map([...byPart].map(([id, x]) => [id, x.meshId]));
      previewTargets.setState({ swapped: m });
      const undo = h.swapMeshes(byPart), clear = forget('swapped', m);
      return () => { undo(); clear(); };
    },
    moveInstances(t) {
      const m = new Map(t);
      previewTargets.setState({ moved: m });
      const undo = h.moveInstances(t), clear = forget('moved', m);
      return () => { undo(); clear(); };
    },
    showLabels: (l) => h.showLabels(l),
  };
};

/** A running preview reports what it shows (e.g. the nest's current best). */
export function setPreviewMessage(message: string) {
  const p = scene.getState().preview;
  if (p) scene.setState({ preview: { ...p, message } });
}

let active: { commandId: string; params: unknown; handle?: PreviewHandle; build: unknown } | undefined;
/** True while a preview is on screen or loading: its meshes are in use but not in the build. */
export const previewActive = () => !!active;
/** True while Apply runs the previewed command. */
let applying = false;

export async function startPreview(commandId: string, params: unknown) {
  // a panel reacting to the build its Apply just changed must not open a new preview behind it (it stayed open)
  if (applying) return;
  cancelPreview();
  const cmd = getCommand(commandId);
  if (!cmd?.preview) return;
  const me = { commandId, params, handle: undefined as PreviewHandle | undefined, build: scene.getState().build as unknown };
  active = me;
  scene.setState({ preview: { commandId, label: cmd.label, loading: true } });
  try {
    const h = await cmd.preview(context(), params);
    if (active !== me) { h.dispose(); return; }
    me.handle = h;
    scene.setState({ preview: { commandId, label: cmd.label, loading: false, message: scene.getState().preview?.message } });
  } catch (e) {
    if (active === me) { active = undefined; scene.setState({ preview: undefined, error: `${cmd.label} preview failed: ${e instanceof Error ? e.message : String(e)}` }); }
  }
}

export async function applyPreview() {
  const a = active;
  if (!a) return;
  active = undefined;
  applying = true;
  try { await run(a.commandId, a.params); } finally { applying = false; }
  a.handle?.dispose();
  scene.setState({ preview: undefined });
}

export function cancelPreview() {
  const a = active;
  active = undefined;
  a?.handle?.dispose();
  if (scene.getState().preview) scene.setState({ preview: undefined });
}
// a new session (restore) drops a preview of the old build
onNewSession(cancelPreview);
// Any other change to the build (undo, delete, a drag, a setting) ends the preview too: it was computed for the build
// it started on, and Apply would commit that result onto a different one. Apply itself clears `active` first.
scene.subscribe((s) => { if (active && s.build !== active.build) cancelPreview(); });
