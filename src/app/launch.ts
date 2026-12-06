/**
 * Files opened from the system (double-click, Open with, drag onto the dock icon) once Buildroom is installed:
 * the manifest's `file_handlers` (generated from src/io/formats.ts) make Chrome/Edge hand them to the page
 * through `launchQueue`. With `launch_handler` focus-existing an open window takes them; otherwise a new one
 * starts. They go the same way as a drop: one saved build opens (and Save writes back to it), anything else
 * is added as parts. They wait for autosave to restore, so the restored build never replaces them.
 */
import { whenRestored } from './autosave';
import { addFiles, type FileHandle } from './project';

interface LaunchParams { files: readonly (FileHandle & { kind?: string })[] }
interface LaunchQueue { setConsumer(consumer: (params: LaunchParams) => void): void }

/** Hand launched files to the build. The handles come from the system, so no file picker or permission prompt is involved. */
export async function openLaunched(handles: readonly (FileHandle & { kind?: string })[]): Promise<boolean> {
  const files = handles.filter((h) => h.kind === undefined || h.kind === 'file');
  if (!files.length) return false;
  await whenRestored();
  return addFiles(await Promise.all(files.map((h) => h.getFile())), [...files]);
}

/** Install the launch consumer (once, from App). Browsers without file handling simply have no `launchQueue`. */
export function startFileLaunch(): void {
  const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer((params) => { void openLaunched(params.files); });
}
