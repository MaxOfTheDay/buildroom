import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Eye, Wrench } from 'lucide-react';
import { partLabel } from '../core/model/diff';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/components/collapsible';
import { Button } from '../ui/components/button';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { SeverityIcon } from '../ui/components/severity';
import { cn } from '../ui/cn';
import { useIssues, focusIssue } from '../core/issues/store';
import { useScene, run, select, scene } from '../core/model/store';
import { show } from '../core/model/visibility';
import { getCommand } from '../core/commands/registry';
import { startPreview } from '../core/commands/preview';
import type { Issue } from '../core/model/types';
import { activeInteraction, activeViewport } from './ViewportHost';
import { PaneHandle, usePane, type PaneSpec } from './Pane';
import { askFileUnits } from './drawer';

type Filter = 'all' | 'error' | 'warning';
const SEV_LABEL = { error: 'Error', warning: 'Warning', info: 'Info' } as const;

export function showIssue(issue: Issue) {
  focusIssue(issue.id);
  // showing an issue on a hidden part shows the part again: you asked to look at it
  const b = scene.getState().build;
  show(issue.instanceId ? [issue.instanceId] : Object.values(b.instances).filter((i) => i.partId === issue.partId).map((i) => i.id));
  if (issue.instanceId) select([issue.instanceId]);
  requestAnimationFrame(() => { if (activeViewport && activeInteraction) activeViewport.frameBox(activeInteraction.selectionBox()); });
}

/** Run an issue's fix: repair takes the part, placement fixes act on the selected instance. */
export function fix(i: Issue) {
  if (i.fixCommandId === 'parts.repair') return run('parts.repair', { partIds: [i.partId!] });
  // the units are the user's call: select the part and put its File units choice in front of them
  if (i.fixCommandId === 'parts.setUnits') { if (i.instanceId) select([i.instanceId]); askFileUnits(); return; }
  // commands with a preview open it (preview before commit); the rest run directly
  if (getCommand(i.fixCommandId!)?.preview) return startPreview(i.fixCommandId!, {});
  if (i.instanceId) select([i.instanceId]);
  return run(i.fixCommandId!);
}

/** Rows drawn at once; a 200-copy build can raise hundreds of spacing warnings. */
const MAX_ROWS = 100;

/** Open height is the user's (handle on the top edge), never the content's: the list scrolls. */
const PANE: PaneSpec = { id: 'tray', min: 120, max: 520, initial: 220, label: 'issues list' };

/**
 * Issues tray. With nothing to report it is a one-line strip; it opens by itself when a new error appears
 * and otherwise remembers whether the user left it open. Machine and Validate leave it out: Machine has no
 * parts to check and Validate lists the same issues in its pre-flight.
 */
export function IssuesTray() {
  const [pane, setPane] = usePane(PANE);
  const open = !pane.hidden;
  const setOpen = (o: boolean) => setPane({ ...pane, hidden: !o });
  const stage = useScene((s) => s.stage);
  const [filter, setFilter] = useState<Filter>('all');
  const issues = useIssues((s) => s.issues);
  const counts = useIssues((s) => s.counts);
  const pending = useIssues((s) => s.pending);
  const focused = useIssues((s) => s.focused);
  const build = useScene((s) => s.build);
  const shown = issues.filter((i) => filter === 'all' || i.severity === filter);
  const fixable = [...new Set(issues.filter((i) => i.fixCommandId === 'parts.repair').map((i) => i.partId!))];
  // one pass over the instances, not one per issue row (200 copies × hundreds of spacing issues)
  const copyCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of Object.values(build.instances)) m.set(i.partId, (m.get(i.partId) ?? 0) + 1);
    return m;
  }, [build.instances]);
  const copies = (pid?: string) => (pid ? copyCount.get(pid) ?? 0 : 0);
  const hasParts = Object.keys(build.parts).length > 0;
  const canRepair = fixable.length > 0 && !!getCommand('parts.repair');
  // a new error opens the tray, whatever the user chose before
  const lastErrors = useRef(counts.error);
  useEffect(() => { if (counts.error > lastErrors.current) setPane((p) => ({ ...p, hidden: false })); lastErrors.current = counts.error; }, [counts.error, setPane]);

  if (stage === 'machine' || stage === 'validate') return null;
  if (issues.length === 0) {
    return (
      <section className="tray strip" aria-label="Issues">
        <div className="tray-head">
          <h2>Issues</h2>
          <span className="text-xs text-muted-foreground" role="status">
            {pending > 0 ? `Checking ${pending} part${pending === 1 ? '' : 's'}…` : !hasParts ? 'None yet' : 'None'}
          </span>
        </div>
      </section>
    );
  }

  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section className={cn('tray', open && 'open')} aria-label="Issues" style={open ? { height: pane.size } : undefined}>
        {open && <PaneHandle spec={PANE} edge="top" state={pane} set={setPane} />}
        <div className="tray-head">
          <CollapsibleTrigger className="flex items-center gap-2 rounded-sm">
            <h2>Issues</h2><ChevronDown className={cn('size-3.5 text-muted-foreground transition-transform', !open && 'rotate-180')} />
          </CollapsibleTrigger>
          {issues.length > 0 && (
            <ToggleGroup type="single" size="sm" variant="outline" spacing={1} aria-label="Filter issues" value={filter}
              onValueChange={(f) => { if (f) { setFilter(f as Filter); setOpen(true); } }}>
              <ToggleGroupItem value="all" className="h-6 rounded-full px-2.5 text-xs data-[state=on]:bg-selected data-[state=on]:text-selected-foreground">All {issues.length}</ToggleGroupItem>
              <ToggleGroupItem value="error" className="h-6 rounded-full px-2.5 text-xs data-[state=on]:bg-selected data-[state=on]:text-selected-foreground">Errors {counts.error}</ToggleGroupItem>
              <ToggleGroupItem value="warning" className="h-6 rounded-full px-2.5 text-xs data-[state=on]:bg-selected data-[state=on]:text-selected-foreground">Warnings {counts.warning}</ToggleGroupItem>
            </ToggleGroup>
          )}
          {pending > 0 && <span className="text-xs text-muted-foreground">Checking {pending} part{pending === 1 ? '' : 's'}…</span>}
          <div className="spacer" />
          {canRepair && <Button size="sm" variant="outline" onClick={() => run('parts.repair', { partIds: fixable })}><Wrench />Repair {fixable.length} part{fixable.length === 1 ? '' : 's'}</Button>}
          {canRepair && <Button size="sm" variant="outline" onClick={() => startPreview('parts.repair', { partIds: fixable })}><Eye />Preview</Button>}
        </div>
        <CollapsibleContent>
          {shown.length === 0 ? (
            <p>{`No ${filter === 'error' ? 'errors' : filter === 'warning' ? 'warnings' : 'notes'}. Choose All to see the rest.`}</p>
          ) : (
            <div className="tray-list">
              <table>
                <thead className="sr-only">
                  <tr><th scope="col">Severity</th><th scope="col">Part (shows it)</th><th scope="col">Problem</th><th scope="col">Fix</th></tr>
                </thead>
                <tbody>
                  {shown.slice(0, MAX_ROWS).map((i) => (
                    // the row is the link: a click anywhere shows the issue; the part name is the keyboard stop
                    <tr key={i.id} className={i.id === focused ? 'focused' : ''} onClick={(e) => { if (!(e.target as Element).closest('td.act')) showIssue(i); }}>
                      <td className="sev"><span className="inline-flex items-center gap-1.5"><SeverityIcon severity={i.severity} decorative />{SEV_LABEL[i.severity]}</span></td>
                      <td className="name"><Button variant="ghost" size="xs" className="row-link" onClick={(e) => { e.stopPropagation(); showIssue(i); }}>{partLabel(build.parts[i.partId!]?.name ?? '')}{copies(i.partId) > 1 && <span className="q"> ×{copies(i.partId)}</span>}</Button></td>
                      <td className="selectable">{i.message}</td>
                      <td className="act">{i.fixCommandId && getCommand(i.fixCommandId) && <Button variant="outline" size="xs" onClick={() => fix(i)}>{getCommand(i.fixCommandId)!.label}</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length > MAX_ROWS && <p className="muted">{shown.length - MAX_ROWS} more.</p>}
            </div>
          )}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
