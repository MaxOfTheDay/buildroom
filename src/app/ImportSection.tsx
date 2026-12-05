import { useRef } from 'react';
import { useScene, run } from '../core/model/store';
import { lastImportReport } from '../core/commands/ops/import';
import { Button } from '../ui/components/button';
import { IssueNote, SeverityIcon } from '../ui/components/severity';

/** Import stage: file picker, running jobs and the outcome of the last import. */
export function ImportSection() {
  const input = useRef<HTMLInputElement>(null);
  const jobs = useScene((s) => s.jobs);
  const error = useScene((s) => s.error);
  useScene((s) => s.historyLabels); // re-render after each command so the report is current
  return (
    <section>
      <h2>Add files</h2>
      <p className="muted">STL and 3MF. Drop files on the viewport or choose them here. Parts land in rows on the plate; 3MF files keep their own placement.</p>
      <div className="toolrow">
        <Button onClick={() => input.current?.click()}>Choose files</Button>
        <input ref={input} type="file" multiple accept=".stl,.3mf" hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void run('parts.import', { files }); }} />
      </div>
      {jobs.map((j) => (
        <div key={j.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}><span>{j.message ?? j.label}</span><Button variant="outline" size="xs" onClick={() => j.abort.abort()}>Cancel</Button></div>
          <div className="progress" role="progressbar" aria-valuenow={Math.round(j.fraction * 100)}><div style={{ width: `${j.fraction * 100}%` }} /></div>
        </div>
      ))}
      {error && <IssueNote severity="error">{error}</IssueNote>}
      {lastImportReport.length > 0 && (
        <ul className="partlist">{lastImportReport.map((r, i) => <li key={i}><span className="flex items-center gap-1.5">{!r.ok && <SeverityIcon severity="warning" />}{r.file}</span><span className="q" style={{ textAlign: 'right' }}>{r.message}</span></li>)}</ul>
      )}
    </section>
  );
}
