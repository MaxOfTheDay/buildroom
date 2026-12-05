import * as React from 'react';
import { cva } from 'class-variance-authority';
import { Info, OctagonAlert, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/ui/cn';

/**
 * Issue states, after IBM Carbon's status indicators: every severity has its own shape *and* colour,
 * so states never rely on colour alone. Severity names match `Issue['severity']` in core/model/types.ts.
 */
export type Severity = 'error' | 'warning' | 'info';

const LABEL: Record<Severity, string> = { error: 'Error', warning: 'Warning', info: 'Info' };
const ICON = { error: OctagonAlert, warning: TriangleAlert, info: Info } as const;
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

const noteVariants = cva('flex items-start gap-2 rounded-md border-l-[3px] px-3 py-2 text-[13px] text-foreground', {
  variants: { severity: { error: 'border-bad bg-bad-soft', warning: 'border-warn bg-warn-bg', info: 'border-info bg-info-bg' } },
});

/**
 * Inline notification (Carbon pattern): a located issue or a panel-level notice, with an optional fix action
 * and dismiss. Errors are announced (role=alert); warnings and info are polite (role=status).
 */
export function IssueNote({ severity, title, children, action, onDismiss, className, ...props }: {
  severity: Severity;
  title?: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?(): void;
} & Omit<React.ComponentProps<'div'>, 'title'>) {
  return (
    <div data-slot="issue-note" role={severity === 'error' ? 'alert' : 'status'} className={cn(noteVariants({ severity }), className)} {...props}>
      <SeverityIcon severity={severity} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="text-muted-foreground">{children}</div>}
        {action && <div className="mt-1 flex gap-2">{action}</div>}
      </div>
      {onDismiss && (
        <button type="button" aria-label="Dismiss" onClick={onDismiss} className="-mr-1 rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
