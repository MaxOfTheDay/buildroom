import { useMemo, useState } from 'react';
import { Wrench } from 'lucide-react';
import { partLabel } from '../core/model/diff';
import { Collapsible, CollapsibleContent } from '../ui/components/collapsible';
import { Button } from '../ui/components/button';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { SeverityIcon } from '../ui/components/severity';
import { IssueGroup, IssueList, IssueRow } from '../ui/components/issue-row';
import { ListRow } from '../ui/components/list-row';
import { setHover } from '../core/model/hover';
import { ActionMenu } from './PartMenu';
import { groupIssues } from '../core/issues/group';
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
import { placementIssues, placementTarget, repairTarget, unitsTarget, type FixTarget } from '../core/issues/fix-target';
import { FixButton, runFix } from './FixButton';
import { ACCEPTABLE } from '../core/issues/mesh-issues';
import { useNextStep } from './NextStepButton';

type Filter = 'all' | 'error' | 'warning' | 'info';

/** How much larger than the copies a shown issue is framed (journey review W10). */
export const ISSUE_ROOM = 1.4;

/** Show an issue: select its copy (or every copy in `also`, for a row that stands for several), frame, highlight. */
export function showIssue(issue: Issue, also: Issue[] = []) {
  focusIssue(issue.id);
  // showing an issue on a hidden part shows the part again: you asked to look at it
  const b = scene.getState().build;
  const ids = [issue, ...also].map((i) => i.instanceId).filter((id): id is string => !!id);
  show(ids.length ? ids : Object.values(b.instances).filter((i) => i.partId === issue.partId).map((i) => i.id));
  if (ids.length) select([...new Set(ids)]);
  // with room around it (ISSUE_ROOM): the overlays stay clear of the part and the plate around it shows where it sits
  requestAnimationFrame(() => { if (activeViewport && activeInteraction) activeViewport.frameBox(activeInteraction.selectionBox(), ISSUE_ROOM); });
}

/**
 * What fixing these issues changes, if one fix answers them all (docs/design-system.md, "Fix buttons"): Repair takes
 * their parts, placement fixes only their copies (an overlap's other copy too), never the rest of the build.
 */
export function fixTarget(issues: Issue[]): FixTarget | undefined {
  const b = scene.getState().build;
  const id = issues[0]?.fixCommandId;
  if (!id) return undefined;
  if (issues.every((i) => i.fixCommandId === 'parts.repair')) return repairTarget(b, issues);
  if (id === 'parts.setUnits' && issues.length === 1 && issues[0].partId) return unitsTarget(b, issues[0].partId, issues[0].detail);
  if (placementIssues(issues).length === issues.length) return placementTarget(b, issues);
  return undefined;
}

/** Run an issue's fix on exactly what it names. */
export function fix(i: Issue) { fixAll([i]); }

/** One fix for several issues (an IssueGroup, a ×N row): on their parts or copies only; the selection stays. */
export function fixAll(issues: Issue[]) {
  const t = fixTarget(issues);
  if (t) return runFix(t);
  // a fix without a target of its own: previewed commands open their preview, the rest run
  const id = issues[0]?.fixCommandId;
  if (!id) return;
  if (getCommand(id)?.preview) return void startPreview(id, {});
  return void run(id);
}

/**
 * Accept (a design warning, such as thin arms meant to be thin) or Reopen (an accepted one) for these issues' parts:
 * the row's one action when it has no fix (journey review W3). Undoable; Reopen is quiet, Accept is outline.
 */
export function AcceptButton({ issues, all = false }: { issues: Issue[]; all?: boolean }) {
  const i = issues[0];
  if (!i?.partId || !ACCEPTABLE.has(i.kind) || (i.severity !== 'warning' && !i.accepted)) return null;
  const partIds = [...new Set(issues.map((x) => x.partId!))];
  const accept = !i.accepted;
  return (
    <Button variant={accept ? 'outline' : 'ghost'} size="xs" title={accept ? 'This is how the part is meant to be: stop flagging it (undoable, saved with the build)' : 'Flag it again'}
      onClick={() => void run('parts.acceptIssue', { partIds, kind: i.kind, accepted: accept })}>
      {accept ? (all && partIds.length > 1 ? `Accept all ${partIds.length}` : 'Accept') : 'Reopen'}
    </Button>
  );
}

/** Rows drawn per group at once; a 200-copy build can raise hundreds of spacing warnings. */
const MAX_ROWS = 100;

/**
 * A list of issues grouped by kind (docs/design-system.md, "Issue rows and copy"): a group of one is a plain
 * IssueRow, more is an IssueGroup with the one fix for all of them, opened by the user only. Used by the Issues
 * panel and Validate's checks; `className` lets a caller indent it under something.
 */
export function IssueGroups({ issues, label, className }: { issues: Issue[]; label?: string; className?: string }) {
  const focused = useIssues((s) => s.focused);
  const build = useScene((s) => s.build);
  const groups = useMemo(() => groupIssues(issues), [issues]);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; lead: { label: string; icon: React.ReactNode; run(): void }[] }>();
  const name = (i: Issue) => partLabel(build.parts[i.partId!]?.name ?? '');
  const fixLabel = (id?: string) => (id && getCommand(id)?.label) || undefined;
  // a fix says what it touches (docs/design-system.md, "Fix buttons"): pointing at it lights its copies
  // the row names its part, so its fix keeps the verb ("Repair", "Nest apart"); the card still lists the copies it moves
  const rowFix = (xs: Issue[]) => {
    const t = fixTarget(xs);
    if (t) return <FixButton plain={t.commandId === 'parts.repair' || t.commandId === 'parts.setUnits'} variant="outline" size="xs" target={t} run={() => runFix(t)}>{t.verb}</FixButton>;
    const l = fixLabel(xs[0]?.fixCommandId);
    return l ? <Button variant="outline" size="xs" onClick={() => fixAll(xs)}>{l}</Button> : <AcceptButton issues={xs} />;
  };
  const rowFixLabel = (xs: Issue[]) => fixTarget(xs)?.label ?? fixLabel(xs[0]?.fixCommandId);
  // right-click on an issue: it is shown (its copies selected), then the menu offers its fix above the part's actions
  const menuFor = (shown: Issue, all: Issue[], fixIt?: { label: string; run(): void }) => (at: { x: number; y: number }) => {
    showIssue(shown, all);
    setMenu({ at, lead: fixIt ? [{ ...fixIt, icon: <Wrench /> }] : [] });
  };
  // the pointer on an issue lights its copy (or part) in the 3D view, as the parts list does
  const hoverOn = (i: Issue) => (on: boolean) => setHover(on ? (i.instanceId ? { instance: i.instanceId } : { part: i.partId }) : {});
  return (
    <>
    <IssueList aria-label={label} className={className}>
      {groups.map((g) => {
        if (g.issues.length === 1) {
          const i = g.issues[0];
          const l = rowFixLabel([i]);
          return <IssueRow key={g.key} severity={i.severity} title={i.title} part={name(i)} detail={i.detail} hint={i.hint}
            focused={i.id === focused} onShow={() => showIssue(i)} action={rowFix([i])} onHover={hoverOn(i)}
            onMenu={menuFor(i, [], l ? { label: l, run: () => fix(i) } : undefined)} />;
        }
        // one fix for the group: its own command, or a placement fix that gives each copy its own step
        const gt = fixTarget(g.issues);
        const gl = (g.groupFix || gt) && (gt?.label ?? fixLabel(g.groupFix));
        return (
          <IssueGroup key={g.key} severity={g.severity} title={g.title} summary={g.summary} hint={g.hint}
            focused={g.issues.some((i) => i.id === focused)} open={openGroups.has(g.key)}
            onOpenChange={(o) => setOpenGroups((s) => { const n = new Set(s); if (o) n.add(g.key); else n.delete(g.key); return n; })}
            onMenu={menuFor(g.issues[0], g.issues, gl ? { label: gl, run: () => fixAll(g.issues) } : undefined)}
            action={gl ? (gt ? <FixButton variant="outline" size="xs" target={gt} run={() => fixAll(g.issues)} />
              : <Button variant="outline" size="xs" onClick={() => fixAll(g.issues)}>{gl}</Button>) : <AcceptButton issues={g.issues} all />}>
            {g.rows.slice(0, MAX_ROWS).map((r) => {
              const rl = rowFixLabel(r.issues);
              return <IssueRow key={r.issue.id} part={name(r.issue)} count={copiesIn(r.issues)} detail={r.issue.detail}
                focused={r.issues.some((i) => i.id === focused)} onShow={() => showIssue(r.issue, r.issues)} onHover={hoverOn(r.issue)}
                onMenu={menuFor(r.issue, r.issues, rl ? { label: rl, run: () => fixAll(r.issues) } : undefined)}
                action={!gl && !ACCEPTABLE.has(r.issue.kind) && rowFix(r.issues)} />;
            })}
            {g.rows.length > MAX_ROWS && <ListRow className="issue-row nested" level={2}><span className="issue-row-indent" /><span className="issue-row-muted">{g.rows.length - MAX_ROWS} more</span></ListRow>}
          </IssueGroup>
        );
      })}
    </IssueList>
    <ActionMenu at={menu?.at} fixed lead={menu?.lead} onClose={() => setMenu(undefined)} />
    </>
  );
}

/** Open height is the user's (handle on the top edge), never the content's: the list scrolls. Closed on a first visit. */
const PANE: PaneSpec = { id: 'issues', min: 120, max: 520, initial: 220, label: 'issues list', initialHidden: true };

/** ×N on a row counts its copies, not its issues: one copy too close to two others is one copy. */
const copiesIn = (xs: Issue[]) => new Set(xs.map((i) => i.instanceId ?? i.id)).size;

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
  const empty = useScene((s) => Object.keys(s.build.instances).length === 0);
  const open = !pane.hidden && issues.length > 0;
  const setOpen = (o: boolean) => setPane({ ...pane, hidden: !o });
  const shown = useMemo(() => issues.filter((i) => filter === 'all' || i.severity === filter), [issues, filter]);
  const build = useScene((s) => s.build);
  const step = useNextStep(stage);
  // one Repair per screen: the panel offers it only while the stage header doesn't (it leaves harmless warnings alone)
  const repair = useMemo(() => (step.kind === 'command' && step.commandId === 'parts.repair' ? undefined : repairTarget(build, issues)), [step, build, issues]);
  const canRepair = !!repair && !!getCommand('parts.repair');
  // nothing to report on an empty build: the welcome card is the only thing to read
  if (stage === 'machine' || (empty && pending === 0)) return null;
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
          {open && canRepair && <FixButton size="sm" variant="outline" target={repair!} run={() => startPreview('parts.repair', { partIds: repair!.partIds })} note="Opens a preview first."><Wrench />{repair!.label}</FixButton>}
        </div>
        <CollapsibleContent>
          {shown.length === 0 ? (
            <p>{`No ${filter === 'error' ? 'errors' : filter === 'warning' ? 'warnings' : 'notes'}.`}</p>
          ) : (
            <div className="tray-list">
              <IssueGroups issues={shown} label="Issues" />
            </div>
          )}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
