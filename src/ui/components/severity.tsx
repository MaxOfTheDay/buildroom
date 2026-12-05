import * as React from 'react';
import { cva } from 'class-variance-authority';
import { X } from 'lucide-react';
import { cn } from '@/ui/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

/**
 * Issue states, after IBM Carbon's status indicators: every severity has its own shape *and* colour,
 * so states never rely on colour alone. Severity names match `Issue['severity']` in core/model/types.ts.
 */
export type Severity = 'error' | 'warning' | 'info';

const LABEL: Record<Severity, string> = { error: 'Error', warning: 'Warning', info: 'Info' };
/*
 * Filled status shapes with a knocked-out glyph (Carbon), drawn on lucide's 24 grid so they sit with its icons.
 * Filled, so the shape still reads at 12–14 px where outlines blur into circles: octagon = error,
 * triangle = warning, circle = info. The glyph takes the surface colour (--on-status).
 */
type ShapeProps = React.SVGProps<SVGSVGElement>;
const svg = (props: ShapeProps, body: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" stroke="none" {...props}>{body}</svg>
);
const GLYPH = 'var(--on-status)';
const ErrorShape = (p: ShapeProps) => svg(p, <>
  <path d="M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86z" />
  <path d="M12 7v6" stroke={GLYPH} strokeWidth="2.4" strokeLinecap="round" /><circle cx="12" cy="16.8" r="1.4" fill={GLYPH} />
</>);
const WarningShape = (p: ShapeProps) => svg(p, <>
  <path d="M10.27 3.4a2 2 0 0 1 3.46 0l8.5 14.73A2 2 0 0 1 20.5 21h-17a2 2 0 0 1-1.73-2.87z" />
  <path d="M12 9v5" stroke={GLYPH} strokeWidth="2.4" strokeLinecap="round" /><circle cx="12" cy="17.4" r="1.4" fill={GLYPH} />
</>);
const InfoShape = (p: ShapeProps) => svg(p, <>
  <circle cx="12" cy="12" r="10" />
  <path d="M12 11v6" stroke={GLYPH} strokeWidth="2.4" strokeLinecap="round" /><circle cx="12" cy="7.6" r="1.4" fill={GLYPH} />
</>);
const ICON = { error: ErrorShape, warning: WarningShape, info: InfoShape } as const;
const TEXT: Record<Severity, string> = { error: 'text-bad', warning: 'text-warn', info: 'text-info' };

/** Shape + colour marker for one severity. Has an accessible label unless `decorative`. */
export function SeverityIcon({ severity, className, decorative }: { severity: Severity; className?: string; decorative?: boolean }) {
  const Icon = ICON[severity];
  return <Icon data-slot="severity-icon" data-severity={severity} className={cn('size-4 shrink-0', TEXT[severity], className)}
    aria-hidden={decorative ? true : undefined} aria-label={decorative ? undefined : LABEL[severity]} role={decorative ? undefined : 'img'} />;
}

const countVariants = cva('inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-xs font-semibold tabular-nums', {
  variants: { severity: { error: 'bg-bad-soft text-bad', warning: 'bg-warn-bg text-warn', info: 'bg-info-bg text-info' } },
});

/** Count of issues of one severity (stage rail, tray header). Renders nothing for 0 unless `showZero`. */
export function SeverityCount({ severity, count, showZero, className }: { severity: Severity; count: number; showZero?: boolean; className?: string }) {
  if (!count && !showZero) return null;
  return (
    <span data-slot="severity-count" className={cn(countVariants({ severity }), className)} aria-label={`${count} ${LABEL[severity].toLowerCase()}${count === 1 ? '' : 's'}`}>
      <SeverityIcon severity={severity} decorative className="size-3.5" />{count}
    </span>
  );
}

const noteVariants = cva('flex items-start gap-2 rounded-md border-l-[3px] px-3 py-2 text-sm text-foreground', {
  variants: { severity: { error: 'border-bad', warning: 'border-warn', info: 'border-info' } },
});

/**
 * Inline notification (Carbon pattern; no tinted fill: the bar and the icon carry the severity, the text stays plain): a located issue or a panel-level notice, with an optional fix action
 * and dismiss. Errors are announced (role=alert); warnings and info are polite (role=status).
 * With `onShow` the note itself is the link to the issue (rule 14): a click anywhere but its buttons shows it, and the
 * title is a button for the keyboard. No separate "Show" button.
 */
export function IssueNote({ severity, title, children, action, onDismiss, onShow, className, ...props }: {
  severity: Severity;
  title?: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?(): void;
  onShow?(): void;
} & Omit<React.ComponentProps<'div'>, 'title'>) {
  const showable = !!onShow;
  return (
    // the whole note is a pointer target; its title button is the keyboard path
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div data-slot="issue-note" data-showable={showable || undefined} role={severity === 'error' ? 'alert' : 'status'}
      className={cn(noteVariants({ severity }), showable && 'cursor-pointer hover:bg-accent/60', className)}
      onClick={showable ? (e) => { if (!(e.target as Element).closest('button:not([data-slot=issue-note-show])')) onShow!(); } : undefined} {...props}>
      <SeverityIcon severity={severity} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title && (showable
          ? <button type="button" data-slot="issue-note-show" className="cursor-pointer border-0 bg-transparent p-0 text-left font-medium text-foreground hover:underline focus-visible:underline" onClick={(e) => { e.stopPropagation(); onShow!(); }}>{title}</button>
          : <div className="font-medium">{title}</div>)}
        {children && <div className="text-muted-foreground">{children}</div>}
        {action && <div className="mt-1 flex flex-wrap gap-2">{action}</div>}
      </div>
      {onDismiss && (
        <button type="button" aria-label="Dismiss" onClick={onDismiss} className="-mr-1 rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * A status mark the user can act on (rule 14 in docs/design-system.md): hover says what it is, click goes there.
 * Looks like the plain icon (no button chrome), with a pointer cursor and a soft hover/focus ring.
 * `label` is the issue in words ("Open edges: 12 edges have one face"); `onShow` selects, frames and highlights it.
 */
export function SeverityMark({ severity, label, onShow, className }: { severity: Severity; label: string; onShow(): void; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" data-slot="severity-mark" aria-label={`${LABEL[severity]}: ${label}. Show it`}
          className={cn('inline-flex cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent p-0.5 -m-0.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring', className)}
          onClick={(e) => { e.stopPropagation(); onShow(); }}>
          <SeverityIcon severity={severity} decorative className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-64 text-pretty">{label}</TooltipContent>
    </Tooltip>
  );
}
