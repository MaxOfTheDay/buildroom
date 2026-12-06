import { useMemo, useState } from 'react';
import { Eye, Wrench } from 'lucide-react';
import { partLabel } from '../core/model/diff';
import { Collapsible, CollapsibleContent } from '../ui/components/collapsible';
import { Button } from '../ui/components/button';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { SeverityIcon } from '../ui/components/severity';
import { cn } from '../ui/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { useIssues, focusIssue } from '../core/issues/store';
import { useScene, run, select, scene } from '../core/model/store';
import { show } from '../core/model/visibility';
import { getCommand } from '../core/commands/registry';
import { startPreview } from '../core/commands/preview';
import type { Issue } from '../core/model/types';
import { activeInteraction, activeViewport } from './ViewportHost';
import { PaneHandle, PaneToggle, usePane, type PaneSpec } from './Pane';
import { askFileUnits } from './drawer';

type Filter = 'all' | 'error' | 'warning' | 'info';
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

/** Open height is the user's (handle on the top edge), never the content's: the list scrolls. Closed on a first visit. */
const PANE: PaneSpec = { id: 'issues', min: 120, max: 520, initial: 220, label: 'issues list', initialHidden: true };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Issues: the build's issue list, docked under the viewport in every stage but Machine (which has no parts).
 * One header line, always the same height and place: "Issues", then the counts ("3 errors · 1 warning") or
 * what holds instead ("No parts yet", "No issues"). The list opens only on request (the header, or a count,
 * which also filters) and stays as the user left it: new issues update the counts, never the panel
 * (docs/design-system.md, "Calm" rule 2, and "Issues panel"). Running checks show in the status line.
 */
export function IssuesTray() {
  const [pane, setPane] = usePane(PANE);
  const stage = useScene((s) => s.stage);
  const [filter, setFilter] = useState<Filter>('all');
  const issues = useIssues((s) => s.issues);
  const counts = useIssues((s) => s.counts);
  const pending = useIssues((s) => s.pending);
  const focused = useIssues((s) => s.focused);
  const build = useScene((s) => s.build);
  const open = !pane.hidden && issues.length > 0;
  const setOpen = (o: boolean) => setPane({ ...pane, hidden: !o });
  const shown = issues.filter((i) => filter === 'all' || i.severity === filter);
  const fixable = [...new Set(issues.filter((i) => i.fixCommandId === 'parts.repair').map((i) => i.partId!))];
  // one pass over the instances, not one per issue row (200 copies × hundreds of spacing issues)
  const copyCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of Object.values(build.instances)) m.set(i.partId, (m.get(i.partId) ?? 0) + 1);
    return m;
  }, [build.instances]);
  const copies = (pid?: string) => (pid ? copyCount.get(pid) ?? 0 : 0);
  const canRepair = fixable.length > 0 && !!getCommand('parts.repair');
  // nothing to report on an empty build: the welcome card is the only thing to read
  if (stage === 'machine' || (Object.keys(build.instances).length === 0 && pending === 0)) return null;
  // VS Code's convention: the counts are always there, the same width and place; zero is a quiet grey
  const sevs = (['error', 'warning', 'info'] as const).filter((v) => v !== 'info' || counts.info > 0);
  const word = { error: 'error', warning: 'warning', info: 'note' } as const;
  const none = issues.length === 0;

  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section className={cn('tray', open && 'open')} aria-label="Issues" style={open ? { height: pane.size } : undefined}>
        {open && <PaneHandle spec={PANE} edge="top" state={pane} set={setPane} />}
        {/* folded, the head is the rail: hovering it highlights the toggle, a click on it (not on a control) opens */}
        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- mouse convenience; the toggle is the keyboard stop */}
        <div className={cn('tray-head', !open && !none && 'pane-rail')} data-side="bottom" onClick={(e) => { if (!open && !none && !(e.target as Element).closest('button')) setOpen(true); }}>
          <PaneToggle spec={PANE} side="bottom" state={{ ...pane, hidden: !open }} set={(s) => setOpen(!s.hidden)} disabledReason={none ? 'No issues' : undefined} />
          <h2>Issues</h2>
          {/* the counts are the filter: a click opens the list showing that severity, a second click shows all */}
          <ToggleGroup type="single" size="sm" variant="default" spacing={1} aria-label="Show issues of one kind" value={open && filter !== 'all' ? filter : ''}
            onValueChange={(f) => { setFilter((f || 'all') as Filter); setOpen(true); }}>
            {sevs.map((v) => (
              <Tooltip key={v}>
                <TooltipTrigger asChild><ToggleGroupItem value={v} disabled={counts[v] === 0} aria-label={plural(counts[v], word[v])} className="h-6 gap-1 px-1.5 text-xs font-normal tabular-nums disabled:opacity-100">
                  <SeverityIcon severity={v} decorative className={cn('size-3.5', counts[v] === 0 && 'text-muted-foreground')} />
                  <span className={cn(counts[v] === 0 && 'text-muted-foreground')}>{counts[v]}</span>
                </ToggleGroupItem></TooltipTrigger>
                <TooltipContent>{pending > 0 ? `${plural(counts[v], word[v])} so far` : plural(counts[v], word[v])}</TooltipContent>
              </Tooltip>
            ))}
          </ToggleGroup>
          <div className="spacer" />
          {open && canRepair && <Button size="sm" variant="outline" onClick={() => run('parts.repair', { partIds: fixable })}><Wrench />Repair {plural(fixable.length, 'part')}</Button>}
          {open && canRepair && <Button size="sm" variant="outline" onClick={() => startPreview('parts.repair', { partIds: fixable })}><Eye />Preview</Button>}
        </div>
        <CollapsibleContent>
          {shown.length === 0 ? (
            <p>{`No ${filter === 'error' ? 'errors' : filter === 'warning' ? 'warnings' : 'notes'}.`}</p>
          ) : (
            <div className="tray-list">
              <table>
                <thead className="sr-only">
                  <tr><th scope="col">Severity</th><th scope="col">Part (shows it)</th><th scope="col">Issue</th><th scope="col">Fix</th></tr>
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
