import { useMemo } from 'react';
import { Circle, CircleCheck, LoaderCircle } from 'lucide-react';
import { useScene, setStage } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { releaseStatus, type ReleaseCheck, type ReleaseStatus } from '../core/stages/release';
import { getCommand } from '../core/commands/registry';
import { Button } from '../ui/components/button';
import { IssueNote, SeverityIcon } from '../ui/components/severity';
import { fix, showIssue } from './IssuesTray';

export function useRelease(): ReleaseStatus {
  const build = useScene((s) => s.build);
  const machine = useScene((s) => s.machine);
  const issues = useIssues((s) => s.issues);
  const inspecting = useIssues((s) => s.pending > 0);
  const measuring = useIssues((s) => s.measuring > 0);
  const checkingPlacement = useIssues((s) => s.checkingPlacement);
  return useMemo(() => releaseStatus(build, machine, issues, { inspecting, measuring, checkingPlacement }), [build, machine, issues, inspecting, measuring, checkingPlacement]);
}

function StateIcon({ state }: { state: ReleaseCheck['state'] }) {
  if (state === 'ok') return <CircleCheck className="size-4 shrink-0 text-good" aria-label="Passed" role="img" />;
  if (state === 'pending') return <Circle className="size-4 shrink-0 text-muted-foreground" aria-label="Not checked yet" role="img" />;
  if (state === 'running') return <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label="Checking" role="img" />;
  return <SeverityIcon severity={state} />;
}

const MAX_NOTES = 4;

/** Validate stage: the pre-flight checklist. Errors block release; each one can be shown and, where possible, fixed. */
export function ValidateSection() {
  const r = useRelease();
  const names = useScene((s) => s.build.parts);
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  return (
    <section>
      <h2>Pre-flight</h2>
      <p className="muted">{r.ready ? (r.warnings ? 'Ready to export. Warnings remain; check them if you are unsure.' : 'Ready to export. Every check passed.') : r.running ? 'Checks are still running.' : !hasParts ? 'Import parts and these checks run on their own.' : 'Fix the errors below before exporting.'}</p>
      <ul className="preflight">
        {r.checks.map((c) => (
          <li key={c.id}>
            <StateIcon state={c.state} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{c.label}</div>
              <div className="muted">{c.detail}</div>
              {c.issues.length > 0 && (
                <div className="mt-2 flex flex-col gap-2">
                  {c.issues.slice(0, MAX_NOTES).map((i) => (
                    <IssueNote key={i.id} severity={i.severity} title={i.partId ? names[i.partId]?.name : undefined}
                      action={<>
                        <Button size="xs" variant="outline" onClick={() => showIssue(i)}>Show</Button>
                        {i.fixCommandId && getCommand(i.fixCommandId) && <Button size="xs" variant="outline" onClick={() => void fix(i)}>{getCommand(i.fixCommandId)!.label}</Button>}
                      </>}>{i.message}</IssueNote>
                  ))}
                  {c.issues.length > MAX_NOTES && <p className="muted">{c.issues.length - MAX_NOTES} more in the Issues tray.</p>}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="toolrow"><Button disabled={!r.ready} onClick={() => setStage('export')}>Continue to export</Button></div>
    </section>
  );
}
