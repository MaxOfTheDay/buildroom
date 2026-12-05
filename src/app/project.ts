/**
 * Save and open whole builds as Buildroom project files (`io/project.ts`): a 3MF any tool opens,
 * which also carries the build. Writing and reading run in the geometry worker; this side only
 * moves the result into a download (save) or the scene (open).
 */
import { scene, startJob } from '../core/model/store';
import { geometryWorker, ensureInWorker } from '../geometry/client';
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
