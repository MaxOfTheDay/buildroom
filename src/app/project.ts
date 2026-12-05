/**
 * Save and open whole builds as Buildroom project files (`io/project.ts`): a 3MF any tool opens,
 * which also carries the build. Writing and reading run in the geometry worker; this side only
 * moves the result into a download (save) or the scene (open).
 */
import { run, scene, startJob, undoResult } from '../core/model/store';
import { geometryWorker, ensureInWorker, isProjectFile } from '../geometry/client';
import { abortable } from '../core/commands/abortable';
import { toManifest } from '../io/project';
import { safeFileName } from '../io/adapters/names';

/** Project files end in .buildroom.3mf: still a 3MF for other tools, and told apart from an export at a glance. */
export const PROJECT_SUFFIX = '.buildroom.3mf';
export const projectFileName = (name: string) => `${safeFileName(name)}${PROJECT_SUFFIX}`;

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The current build as a project file (Blob), written in the worker. Undefined when cancelled. */
export async function projectBlob(signal?: AbortSignal): Promise<Blob | undefined> {
  const build = scene.getState().build;
  const { manifest, meshIds } = toManifest(build);
  await ensureInWorker(meshIds);
  const chunks = await abortable(geometryWorker().saveProject(manifest, meshIds), signal ?? new AbortController().signal);
  return chunks && new Blob(chunks as BlobPart[], { type: 'model/3mf' });
}

/** Save the build as a file (Ctrl+S, the palette). A job: progress and Cancel in the job strip. */
export async function saveBuild(): Promise<boolean> {
  const name = scene.getState().build.name;
  const job = startJob('Saving build');
  try {
    job.progress(0.1, 'Writing project file…');
    const blob = await projectBlob(job.signal);
    if (!blob) return false;
    download(blob, projectFileName(name));
    return true;
  } catch (e) {
    if (!job.signal.aborted) scene.setState({ error: `Saving failed: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  } finally { job.end(); }
}

/**
 * Add files from Add, Ctrl+O or a drop. One saved build on its own opens as the build (undoable); when it
 * replaced parts, its toast also offers to add its parts to the previous build instead.
 */
export async function addFiles(files: File[]): Promise<boolean> {
  if (files.length === 1 && await isProjectFile(files[0]).catch(() => false)) return openProject(files[0]);
  return run('parts.import', { files });
}

/** Open a saved build in place of the current one (one undo step). */
export async function openProject(file: File): Promise<boolean> {
  const replaced = Object.keys(scene.getState().build.instances).length > 0;
  const ok = await run('build.open', { file });
  const r = scene.getState().result;
  if (ok && replaced && r) {
    scene.setState({ result: { ...r, action: { label: 'Add its parts instead', run: () => { undoResult(r.id); void run('parts.import', { files: [file] }); } } } });
  }
  return ok;
}

/** File dialog for a saved build (palette "Open build…"). */
export function pickProject() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.3mf';
  input.onchange = () => { const f = input.files?.[0]; if (f) void openProject(f); };
  input.click();
}
