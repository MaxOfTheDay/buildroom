import { Fragment, useMemo } from 'react';
import { Circle, CircleCheck, LoaderCircle } from 'lucide-react';
import { useScene } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { releaseStatus, type ReleaseCheck, type ReleaseStatus } from '../core/stages/release';
import { SeverityIcon } from '../ui/components/severity';
import { IssueList, IssueRow } from '../ui/components/issue-row';
import { Section } from '../ui/components/panel';
import { IssueGroups } from './IssuesTray';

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
  if (state === 'ok') return <CircleCheck className="size-3.5 shrink-0 text-good" aria-label="Passed" role="img" />;
  if (state === 'pending') return <Circle className="size-3.5 shrink-0 text-muted-foreground" aria-label="Not checked yet" role="img" />;
  if (state === 'running') return <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label="Checking" role="img" />;
  return <SeverityIcon severity={state} className="size-3.5" />;
}

/**
 * The release checks, at the top of Export: one compact row each (state, label, the counted fact, the why behind ⓘ).
 * A check with issues lists them under it, grouped by kind with their one fix (the same rows as the Issues
 * panel), so what blocks export and how to fix it are on this screen. The stage header says whether it is ready.
 */
export function ValidateSection() {
  const r = useRelease();
  return (
    <Section title="Checks">
      <IssueList aria-label="Checks" className="checks">
        {r.checks.map((c) => (
          <Fragment key={c.id}>
            <IssueRow icon={<StateIcon state={c.state} />} title={c.label} detail={c.detail} hint={c.hint} />
            {c.issues.length > 0 && <li><IssueGroups issues={c.issues} label={`${c.label} issues`} className="issue-list-sub" /></li>}
          </Fragment>
        ))}
      </IssueList>
    </Section>
  );
}
