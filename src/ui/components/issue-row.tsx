import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/ui/cn';
import { Hint } from './hint';
import { SeverityIcon, type Severity } from './severity';

/**
 * One issue, one compact row (docs/design-system.md, "Issues"): status icon, short title, the part, the measured
 * detail in muted text, the why behind an ⓘ, at most one fix. The row is the link: a click anywhere but its
 * buttons shows the issue (select, frame, highlight); the title is the keyboard stop. Used by the Issues panel,
 * the part inspector and anything else that lists issues; never style an issue row by hand.
 *
 * Reads "Title · part ×n · detail". Leave `part` out where the part is already the subject (the part inspector);
 * leave `title` out inside an IssueGroup, whose header says it (the part leads there). `severity` omitted = a row
 * inside an IssueGroup (the group carries the icon).
 */
export function IssueRow({ severity, icon, title, part, count, detail, hint, action, focused, onShow, className }: {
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
  className?: string;
}) {
  const head = title ?? part;
  const label = <>{head}{count && count > 1 ? <span className="issue-row-muted"> ×{count}</span> : null}</>;
  return (
    // the whole row is a pointer target; its title button is the keyboard path
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <li data-slot="issue-row" data-severity={severity} data-focused={focused || undefined} className={cn('issue-row', !severity && !icon && 'nested', !onShow && 'static', className)}
      onClick={onShow && ((e) => { if (!(e.target as Element).closest('button:not([data-slot=issue-row-show]), a, input')) onShow(); })}>
      {icon ?? (severity ? <SeverityIcon severity={severity} /> : <span aria-hidden className="issue-row-indent" />)}
      <span className="issue-row-text">
        {onShow
          ? <button type="button" data-slot="issue-row-show" className="issue-row-title" onClick={(e) => { e.stopPropagation(); onShow(); }}>{label}</button>
          : <span className="issue-row-title">{label}</span>}
        {part && title && <span className="issue-row-sub">{part}</span>}
        {detail && <span className="issue-row-muted selectable">{detail}</span>}
      </span>
      {hint && <Hint label="Why this matters">{hint}</Hint>}
      {action && <span className="issue-row-action">{action}</span>}
    </li>
  );
}

/**
 * Several issues of one kind and severity as one row: "Outside build volume · 4 copies", with the one fix that
 * acts on all of them. Opens (by the user only) to an IssueRow per part. A group of one is a plain IssueRow.
 */
export function IssueGroup({ severity, title, summary, hint, action, focused, open, onOpenChange, children }: {
  severity: Severity;
  title: React.ReactNode;
  /** "4 copies", "3 parts". */
  summary: React.ReactNode;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  /** One of its issues is the focused one (shown elsewhere); the group marks it without opening. */
  focused?: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <li data-slot="issue-group" data-severity={severity} data-open={open || undefined} className="issue-group">
      <div className="issue-row" data-focused={focused && !open ? true : undefined}>
        <SeverityIcon severity={severity} />
        <span className="issue-row-text">
          <button type="button" data-slot="issue-group-toggle" className="issue-row-title" aria-expanded={open} aria-controls={id} onClick={() => onOpenChange(!open)}>
            <ChevronRight aria-hidden className={cn('issue-group-chevron', open && 'rotate-90')} />{title}
          </button>
          <span className="issue-row-muted">{summary}</span>
        </span>
        {hint && <Hint label="Why this matters">{hint}</Hint>}
        {action && <span className="issue-row-action">{action}</span>}
      </div>
      {open && <ul id={id} className="issue-list">{children}</ul>}
    </li>
  );
}

/** The list around IssueRows and IssueGroups. */
export function IssueList({ children, className, ...props }: React.ComponentProps<'ul'>) {
  return <ul data-slot="issue-list" className={cn('issue-list', className)} {...props}>{children}</ul>;
}
