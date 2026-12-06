/**
 * Preview before commit (CLAUDE.md §1.3): a command's preview() draws ghost results through
 * the preview host (the viewport registers itself); Apply runs the command, Cancel disposes.
 */
import type { Id, LabelPlacement, PreviewHandle } from '../model/types';
import { scene, context, run, onNewSession } from '../model/store';
import { getCommand } from './registry';

export interface MeshSwap { meshId: Id; highlight?: Uint32Array }
export interface PreviewHost {
  swapMeshes(byPart: Map<Id, MeshSwap>): () => void;
  /** Draw instances at other transforms (column-major) until the returned function is called. */
  moveInstances(transforms: Map<Id, ArrayLike<number>>): () => void;
  /** Draw these labels instead of the copies' own (undefined = no label) until the returned function is called. */
  showLabels(labels: Map<Id, { text: string; placement: LabelPlacement } | undefined>): () => void;
}

let host: PreviewHost | undefined;
export const setPreviewHost = (h: PreviewHost | undefined) => { host = h; };
export const previewHost = (): PreviewHost => host ?? { swapMeshes: () => () => {}, moveInstances: () => () => {}, showLabels: () => () => {} };

/** A running preview reports what it shows (e.g. the nest's current best). */
export function setPreviewMessage(message: string) {
  const p = scene.getState().preview;
  if (p) scene.setState({ preview: { ...p, message } });
}

let active: { commandId: string; params: unknown; handle?: PreviewHandle; build: unknown } | undefined;
/** True while a preview is on screen or loading: its meshes are in use but not in the build. */
export const previewActive = () => !!active;

export async function startPreview(commandId: string, params: unknown) {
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
  await run(a.commandId, a.params);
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
