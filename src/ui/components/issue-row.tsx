import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/ui/cn';
import { HintOn, HintText } from './hint';
import { SeverityIcon, type Severity } from './severity';
import { ListRow, RowList } from './list-row';

/**
 * One issue, one compact row (docs/design-system.md, "Issues" and "Rows"): status icon, short title, the part, the
 * measured detail in muted text, the why behind an ⓘ, at most one fix. A `ListRow`: a click anywhere but its
 * buttons shows the issue (select, frame, highlight); the title is the keyboard path. Used by the Issues panel,
 * the part inspector and anything else that lists issues; never style an issue row by hand.
 *
 * Reads "Title · part ×n · detail". Leave `part` out where the part is already the subject (the part inspector);
 * leave `title` out inside an IssueGroup, whose header says it (the part leads there). `severity` omitted = a row
 * inside an IssueGroup (the group carries the icon).
 */
export function IssueRow({ severity, icon, title, part, count, detail, hint, action, focused, onShow, onMenu, onHover, className }: {
  severity?: Severity;
  /** Replaces the severity icon (a check row's passed / running / not-yet state). */
  icon?: React.ReactNode;
  title?: React.ReactNode;
  part?: React.ReactNode;
  /** More than one copy with this same issue (shown "×3" after the part). */
  count?: number;
  detail?: React.ReactNode;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  focused?: boolean;
  /** Left out for a row that only states something (a passed check): no link, no hover. */
  onShow?(): void;
  /** Right-click or Shift+F10 on the row: its menu, at this point. */
  onMenu?(at: { x: number; y: number }): void;
  /** The pointer entered (true) or left (false): light the part in the 3D view. */
  onHover?(on: boolean): void;
  className?: string;
}) {
  const head = title ?? part;
  const nested = !severity && !icon;
  const label = <>{head}{count && count > 1 ? <span className="issue-row-muted"> ×{count}</span> : null}</>;
  return (
    <ListRow data-severity={severity} level={nested ? 2 : 1} current={focused} className={cn('issue-row', nested && 'nested', className)}
      onActivate={onShow && (() => onShow())} {...rowMenu(onMenu)}
      onPointerEnter={onHover && (() => onHover(true))} onPointerLeave={onHover && (() => onHover(false))}>
      {icon ?? (severity ? <SeverityIcon severity={severity} className="size-3.5" /> : <span aria-hidden className="issue-row-indent" />)}
      <span className="issue-row-text">
        {onShow
          ? <HintOn hint={hint}><button type="button" data-row-main data-slot="issue-row-show" className="issue-row-title">{label}</button></HintOn>
          : hint ? <HintText hint={hint} data-row-main className="issue-row-title">{label}</HintText> : <span className="issue-row-title">{label}</span>}
        {part && title && <span className="issue-row-sub">{part}</span>}
        {detail && <span className="issue-row-muted selectable" title={typeof detail === 'string' ? detail : undefined}>{detail}</span>}
      </span>
      {action && <span className="issue-row-action">{action}</span>}
    </ListRow>
  );
}

/** Right-click and the keyboard's menu keys (Menu, Shift+F10) on a row open its menu; from the keyboard below the row. */
export function rowMenu(onMenu?: (at: { x: number; y: number }) => void) {
  if (!onMenu) return {};
  return {
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }); },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      onMenu({ x: r.left + 24, y: r.bottom });
    },
  };
}

/**
 * Several issues of one kind and severity as one row: "Outside build volume · 4 copies", with the one fix that
 * acts on all of them. The whole head opens and closes it (by the user only), as a group header does in VS Code's
 * Problems; the title is its keyboard button. Opens to an IssueRow per part. A group of one is a plain IssueRow.
 */
export function IssueGroup({ severity, title, summary, hint, action, focused, open, onOpenChange, onMenu, children }: {
  severity: Severity;
  title: React.ReactNode;
  /** "4 copies", "3 parts". */
  summary: React.ReactNode;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  /** One of its issues is the focused one (shown elsewhere); the group marks it while closed. */
  focused?: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  onMenu?(at: { x: number; y: number }): void;
  children: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <li data-slot="issue-group" data-severity={severity} data-open={open || undefined} className="issue-group">
      <ListRow as="div" className="issue-row" current={focused && !open} onActivate={() => onOpenChange(!open)} {...rowMenu(onMenu)}>
        {/* the chevron is the tree's first column, as in the parts list, and never inside the title: an icon in the
            text run sets the run's baseline (the title rode 7 px above its count) */}
        <ChevronRight aria-hidden className={cn('issue-group-chevron', open && 'rotate-90')} />
        <SeverityIcon severity={severity} className="size-3.5" />
        <span className="issue-row-text">
          <HintOn hint={hint}><button type="button" data-row-main data-row-toggle data-slot="issue-group-toggle" className="issue-row-title" aria-expanded={open} aria-controls={id}>{title}</button></HintOn>
          <span className="issue-row-muted">{summary}</span>
        </span>
        {action && <span className="issue-row-action">{action}</span>}
      </ListRow>
      {open && <ul id={id} className="issue-list">{children}</ul>}
    </li>
  );
}

/** The list around IssueRows and IssueGroups: one Tab stop, arrow keys between rows (RowList). */
export function IssueList({ children, className, ...props }: React.ComponentProps<'ul'>) {
  return <RowList data-slot="issue-list" className={cn('issue-list', className)} {...props}>{children}</RowList>;
}
