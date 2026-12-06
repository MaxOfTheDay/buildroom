/**
 * Save and open whole builds as Buildroom project files (`io/project.ts`): a 3MF any tool opens,
 * which also carries the build. Writing and reading run in the geometry worker; this side picks the
 * file (File System Access where the browser has it, else a download) and moves the result into the scene.
 */
import { lastImportJoined, lastImportReport, skippedText, type ImportParams } from '../core/commands/ops/import';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Build } from '../core/model/types';
import { run, scene, settled, startJob, undoResult } from '../core/model/store';
import { geometryWorker, ensureInWorker, isProjectFile } from '../geometry/client';
import { abortable } from '../core/commands/abortable';
import { toManifest } from '../io/project';
import { safeFileName } from '../io/adapters/names';

/** Project files end in .buildroom.3mf: still a 3MF for other tools, and told apart from an export at a glance. */
export const PROJECT_SUFFIX = '.buildroom.3mf';
export const projectFileName = (name: string) => `${safeFileName(name)}${PROJECT_SUFFIX}`;

// ---------------------------------------------------------------- File System Access (Chrome, Edge)

interface WritableFile { write(data: Blob): Promise<void>; close(): Promise<void> }
export interface FileHandle { name: string; getFile(): Promise<File>; createWritable(): Promise<WritableFile> }
type PickerTypes = { description: string; accept: Record<string, string[]> }[];
interface FsWindow {
  showSaveFilePicker?(o: { suggestedName?: string; types?: PickerTypes }): Promise<FileHandle>;
  showOpenFilePicker?(o: { types?: PickerTypes; multiple?: boolean }): Promise<FileHandle[]>;
}
const fs = () => (typeof window === 'undefined' ? {} : window as unknown as FsWindow);
const TYPES: PickerTypes = [{ description: 'Buildroom build', accept: { 'model/3mf': ['.3mf'] } }];
const cancelled = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

// ---------------------------------------------------------------- file state

export interface FileState {
  /** The build as it was last saved to or opened from a file: the build is "saved to a file" while it is still this one. */
  build?: Build;
  at?: number;
  /** Name of that file. */
  name?: string;
  /** Where Save writes without asking (Chrome, Edge), once the user picked a file. */
  handle?: FileHandle;
}
export const fileStore = createStore<FileState>(() => ({}));
export const useFileState = <T>(sel: (s: FileState) => T): T => useStore(fileStore, sel);

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The current build as a project file (Blob), written in the worker. Undefined when cancelled. */
export async function projectBlob(build: Readonly<Build>, signal?: AbortSignal): Promise<Blob | undefined> {
  const { manifest, meshIds } = toManifest(build);
  await ensureInWorker(meshIds);
  const chunks = await abortable(geometryWorker().saveProject(manifest, meshIds), signal ?? new AbortController().signal);
  return chunks && new Blob(chunks as BlobPart[], { type: 'model/3mf' });
}

/**
 * Save the build (Ctrl+S, the build menu, the palette). Writes back to the file it came from or was last
 * saved to when the browser allows it; otherwise asks where (`as`, or the first save), or downloads.
 */
export async function saveBuild({ as = false }: { as?: boolean } = {}): Promise<boolean> {
  let handle = as ? undefined : fileStore.getState().handle;
  // the picker needs the click or key press that asked for it: open it before any other await
  if (!handle && fs().showSaveFilePicker) {
    try { handle = await fs().showSaveFilePicker!({ suggestedName: projectFileName(scene.getState().build.name), types: TYPES }); } catch (e) {
      if (cancelled(e)) return false;
      handle = undefined; // picker refused (e.g. no user gesture): fall back to a download
    }
  }
  // what is saved is the build once the steps already asked for have run: Ctrl+S in the name field commits the new
  // name a moment before it saves, and a file holding the old name would also leave the build marked unsaved
  await settled();
  const build = scene.getState().build;
  const suggested = projectFileName(build.name);
  const job = startJob('Saving build');
  try {
    job.progress(0.1, 'Writing project file…');
    const blob = await projectBlob(build, job.signal);
    if (!blob) return false;
    if (handle) {
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
    } else download(blob, suggested);
    fileStore.setState({ build, at: Date.now(), name: handle?.name ?? suggested, handle });
    return true;
  } catch (e) {
    // the user refused write access to a file the system opened in Buildroom: forget it, so the next save asks where
    if (handle && e instanceof DOMException && e.name === 'NotAllowedError') {
      if (fileStore.getState().handle === handle) fileStore.setState({ handle: undefined });
      scene.setState({ error: `Buildroom may not write to ${handle.name}. Save again to choose where.` });
      return false;
    }
    if (!job.signal.aborted) scene.setState({ error: `Saving failed: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  } finally { job.end(); }
}

// ---------------------------------------------------------------- open

/**
 * Add files from Add, Ctrl+O or a drop. One saved build on its own opens as the build (undoable); when it
 * replaced parts, its toast also offers to add its parts to the previous build instead.
 */
export async function addFiles(files: File[], handles?: FileHandle[]): Promise<boolean> {
  if (files.length === 1 && await isProjectFile(files[0]).catch(() => false)) return openProject(files[0], handles?.[0]);
  return importWithOffer({ files });
}

/**
 * Add files as parts. When some were identical to parts already in the build, they joined those as more copies; the
 * result toast then offers to add them as new parts instead (undo, then import again with `asNew`).
 */
export async function importWithOffer(params: ImportParams): Promise<boolean> {
  const before = scene.getState().result?.id;
  const ok = await run('parts.import', params);
  let r = scene.getState().result;
  if (r?.id === before) r = undefined; // not this import's toast
  // a file that failed beside others that were added is named on the same toast, never dropped silently
  const skipped = ok ? skippedText(lastImportReport) : '';
  if (r && skipped) { r = { ...r, text: `${r.text} · ${skipped}` }; scene.setState({ result: r }); }
  if (ok && r && lastImportJoined > 0 && !params.asNew) {
    scene.setState({ result: { ...r, action: { label: 'Add as new parts', run: () => { if (undoResult(r!.id)) void run('parts.import', { ...params, asNew: true }); } } } });
  }
  return ok;
}

/** Open a saved build in place of the current one (one undo step). `handle` lets Save write back to it. */
export async function openProject(file: File, handle?: FileHandle): Promise<boolean> {
  const replaced = Object.keys(scene.getState().build.instances).length > 0;
  const ok = await run('build.open', { file });
  if (!ok) return false;
  fileStore.setState({ build: scene.getState().build, at: file.lastModified, name: file.name, handle });
  const r = scene.getState().result;
  if (replaced && r) {
    scene.setState({ result: { ...r, action: { label: 'Add its parts instead', run: () => { if (undoResult(r.id)) void run('parts.import', { files: [file] }); } } } });
  }
  return true;
}

/** Choose a saved build to open (build menu, palette). Keeps the file's handle where the browser gives one. */
export async function pickProject() {
  if (fs().showOpenFilePicker) {
    try {
      const [h] = await fs().showOpenFilePicker!({ types: TYPES });
      if (h) await openProject(await h.getFile(), h);
      return;
    } catch (e) { if (cancelled(e)) return; }
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.3mf';
  input.onchange = () => { const f = input.files?.[0]; if (f) void openProject(f); };
  input.click();
}
