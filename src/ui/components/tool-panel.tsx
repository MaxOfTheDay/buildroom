import * as React from 'react';
import { cn } from '@/ui/cn';
import { Button } from '@/ui/components/button';

/**
 * The one pattern for an operation with parameters (CLAUDE.md UI rule 3): its settings scroll, and Cancel / Apply
 * stay pinned under them with one line on what the live preview shows. Enter applies and Esc cancels through the
 * app's shortcuts (src/app/shortcuts.ts), so they work from the viewport too; a focused field or button keeps its Enter. The caller wires the preview:
 *
 *   <ToolPanel status="Cuts Knob into bottom and top" onApply={…} onCancel={…} applyDisabled={!ready}>
 *     <Section …>…</Section>
 *   </ToolPanel>
 */
export function ToolPanel({ children, status, notice, extra, onApply, onCancel, applyLabel = 'Apply', applyDisabled = false, busy = false, className }: {
  children: React.ReactNode;
  /** What the preview shows now, or why Apply is off: one line, read out when it changes. */
  status?: React.ReactNode;
  /** A short line with its own action next to the buttons, e.g. "Off screen · Show" when the preview is out of view. */
  notice?: React.ReactNode;
  /** A quiet action before Cancel that ends the tool another way, e.g. Remove label. */
  extra?: React.ReactNode;
  onApply(): void;
  onCancel(): void;
  applyLabel?: string;
  applyDisabled?: boolean;
  /** The preview is being computed: Apply waits. */
  busy?: boolean;
  className?: string;
}) {
  const canApply = !applyDisabled && !busy;
  return (
    <div data-slot="tool-panel" className={cn('tool-panel', className)}>
      <div className="tool-panel-body">{children}</div>
      <footer className="tool-panel-foot">
        <p className="tool-panel-status" aria-live="polite">{busy ? 'Preparing preview…' : status}</p>
        {notice}
        <div className="tool-panel-actions">
          {extra}
          <Button size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
          <Button size="sm" variant="primary" disabled={!canApply} aria-keyshortcuts="Enter" onClick={onApply}>{applyLabel}</Button>
        </div>
      </footer>
    </div>
  );
}
