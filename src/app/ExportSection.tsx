import { useState } from 'react';
import { Download } from 'lucide-react';
import { useScene, startJob } from '../core/model/store';
import { meshes } from '../geometry/client';
import { adaptersFor } from '../io/adapters';
import { openFiles } from './PartsColumn';
import type { OutputAdapter } from '../core/model/types';
import { Button } from '../ui/components/button';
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

/**
 * Export stage, under the readiness checks: the machine's output adapters. A green build downloads with the one
 * primary; with errors (or checks still running) every button says "anyway", so a test export is a deliberate choice.
 */
export function ExportSection() {
  const build = useScene((s) => s.build);
  const machine = useScene((s) => s.machine);
  const release = useRelease();
  const metrics = useBuildMetrics();
  const issues = useIssues((s) => s.issues);
  const [busy, setBusy] = useState<string | undefined>();
  const [done, setDone] = useState<string[]>([]);
  const [error, setError] = useState<string | undefined>();
  const adapters = adaptersFor(build, machine.outputs);
  const hasParts = Object.keys(build.instances).length > 0;
  // hiding is a view state: hidden copies are still in the build and in every file, so say so before a download
  const hidden = useVisibility((s) => [...s.hidden].filter((id) => build.instances[id]).length);
  // the checks above say what blocks release; the files can still be written for a test, as a deliberate second choice
  const anyway = hasParts && !release.ready;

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
              <Button size="sm" variant="outline" disabled={!hasParts || !!busy} onClick={() => void run([a])} aria-label={`Download ${a.label}${anyway ? ' anyway' : ''}`}><Download />{busy === a.id ? 'Writing…' : anyway ? 'Download anyway' : 'Download'}</Button>
            </li>
          ))}
        </ul>
      )}
      {adapters.length > 1 && <div className="toolrow"><Button variant={anyway ? 'outline' : 'primary'} disabled={!hasParts || !!busy} onClick={() => void run(adapters)}>{anyway ? 'Download all anyway' : 'Download all'}</Button></div>}
      {error && <IssueNote severity="error" className="mt-3">{error}</IssueNote>}
      {done.length > 0 && <p className="muted mt-3">Downloaded {done.join(', ')}.</p>}
    </section>
  );
}
