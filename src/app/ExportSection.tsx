import { useState } from 'react';
import { Download } from 'lucide-react';
import { useScene, setStage, startJob } from '../core/model/store';
import { meshes } from '../geometry/client';
import { adaptersFor } from '../io/adapters';
import { openFiles } from './PartsColumn';
import type { OutputAdapter } from '../core/model/types';
import { Button } from '../ui/components/button';
import { Checkbox } from '../ui/components/checkbox';
import { Label } from '../ui/components/label';
import { IssueNote } from '../ui/components/severity';
import { useRelease } from './ValidateSection';
import { useBuildMetrics } from './BuildMetrics';
import { useIssues } from '../core/issues/store';
import { abortable } from '../core/commands/abortable';
import { showAll, useVisibility } from '../core/model/visibility';

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Export stage: the machine's output adapters. Release needs a green pre-flight, unless the user overrides it. */
export function ExportSection() {
  const build = useScene((s) => s.build);
  const machine = useScene((s) => s.machine);
  const release = useRelease();
  const metrics = useBuildMetrics();
  const issues = useIssues((s) => s.issues);
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState<string | undefined>();
  const [done, setDone] = useState<string[]>([]);
  const [error, setError] = useState<string | undefined>();
  const adapters = adaptersFor(build, machine.outputs);
  const hasParts = Object.keys(build.instances).length > 0;
  // hiding is a view state: hidden copies are still in the build and in every file, so say so before a download
  const hidden = useVisibility((s) => [...s.hidden].filter((id) => build.instances[id]).length);
  const allowed = hasParts && (release.ready || override);

  const run = async (list: OutputAdapter[]) => {
    setError(undefined);
    for (const a of list) {
      setBusy(a.id);
      // a job: the strip shows progress and Cancel (engraving labels can take seconds)
      const job = startJob(`Exporting ${a.label}`);
      try {
        const files = await abortable(a.export(build, { machine, signal: job.signal, progress: job.progress, info: (id) => meshes.info(id), issues, metrics }), job.signal);
        if (!files) break; // cancelled: download nothing
        for (const f of files) download(f.blob, f.fileName);
        setDone((d) => [...d, ...files.map((f) => f.fileName)]);
      } catch (e) {
        if (!job.signal.aborted) setError(`${a.label} failed: ${e instanceof Error ? e.message : String(e)}`);
        break;
      } finally { job.end(); setBusy(undefined); }
    }
  };

  return (
    <section>
      <h2>Files</h2>
      {!hasParts && (
        <IssueNote severity="info" title="Nothing to export yet"
          action={<Button size="xs" variant="outline" onClick={openFiles}>Import files…</Button>}>
          Import parts and place them, then download the build here.
        </IssueNote>
      )}
      {hasParts && !release.ready && (
        <IssueNote severity={release.running ? 'info' : 'error'} title={release.running ? 'Checks are still running' : 'The build has errors'}
          action={<Button size="xs" variant="outline" onClick={() => setStage('validate')}>Go to Validate</Button>}>
          {release.running ? 'Wait for the checks to finish, or export anyway.' : `${release.errors} ${release.errors === 1 ? 'error blocks' : 'errors block'} release. Fix them first, or export anyway for a test.`}
        </IssueNote>
      )}
      {hasParts && !release.ready && (
        <div className="mt-3 flex items-center gap-2"><Checkbox id="export-anyway" checked={override} onCheckedChange={(c) => setOverride(c === true)} /><Label htmlFor="export-anyway" className="text-xs font-normal text-muted-foreground">Export anyway</Label></div>
      )}
      {hasParts && hidden > 0 && (
        <IssueNote severity="info" className="mt-3" title={`Includes ${hidden} hidden ${hidden === 1 ? 'copy' : 'copies'}`}
          action={<Button size="xs" variant="outline" onClick={showAll}>Show all</Button>}>
          Hidden copies are still in the build. Remove them to leave them out.
        </IssueNote>
      )}
      {adapters.length === 0 ? <p className="empty">This machine profile lists no output formats.</p> : (
        <ul className="export-list">
          {adapters.map((a) => (
            <li key={a.id}>
              <div className="min-w-0 flex-1"><div className="font-semibold">{a.label}</div><div className="muted">{a.description}</div></div>
              <Button size="sm" variant="outline" disabled={!allowed || !!busy} onClick={() => void run([a])} aria-label={`Download ${a.label}`}><Download />{busy === a.id ? 'Writing…' : 'Download'}</Button>
            </li>
          ))}
        </ul>
      )}
      {adapters.length > 1 && <div className="toolrow"><Button variant={allowed ? "primary" : "outline"} disabled={!allowed || !!busy} onClick={() => void run(adapters)}>Download all</Button></div>}
      {error && <IssueNote severity="error" className="mt-3">{error}</IssueNote>}
      {done.length > 0 && <p className="muted mt-3">Downloaded {done.join(', ')}.</p>}
    </section>
  );
}
