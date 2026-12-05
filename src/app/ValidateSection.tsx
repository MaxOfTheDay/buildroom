import { useMemo } from 'react';
import { Circle, CircleCheck, LoaderCircle } from 'lucide-react';
import { useScene } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { releaseStatus, type ReleaseCheck, type ReleaseStatus } from '../core/stages/release';
import { SeverityIcon } from '../ui/components/severity';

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

/** Validate stage: the pre-flight checklist, one row per check with its count. The issues themselves are listed once, in the Issues tray below. */
export function ValidateSection() {
  const r = useRelease();
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  return (
    <section>
      <h2>Pre-flight</h2>
      <p className="muted">{r.ready ? (r.warnings ? 'Ready, with warnings.' : 'Ready to export.') : r.running ? 'Checking…' : !hasParts ? 'Add parts to start the checks.' : 'Fix the errors in Issues to export.'}</p>
      <ul className="preflight">
        {r.checks.map((c) => (
          <li key={c.id}>
            <StateIcon state={c.state} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{c.label}</div>
              <div className="muted">{c.detail}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
