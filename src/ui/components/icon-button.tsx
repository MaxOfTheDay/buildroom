import * as React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '@/ui/cn';
import { Kbd } from './kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { formatShortcut } from '@/ui/shortcut';

/**
 * The one icon-only button. Every icon-only control in the app is this: it always has a name (`label`, read by
 * screen readers and shown in the tooltip with its key), shows why when it does not apply (`disabledReason`, still
 * hoverable), and looks the same everywhere on its surface.
 *
 * - `surface="viewport"`: over the 3D view (viewport tokens). The active tool (`checked`, one per radio group)
 *   is filled accent so it reads on the scene; an independent on/off view state (`pressed`, e.g. Section) is a
 *   soft accent with an accent ring, so a view toggle never looks like a second active tool.
 * - `surface="panel"`: in panels and on the part card; pressed = soft accent with an accent border (one primary rule).
 *
 * `pressed` is a toggle (aria-pressed); `checked` is one choice in a radio group (role=radio, aria-checked).
 */
const iconButton = cva(
  'relative inline-flex shrink-0 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:pointer-events-none [&_svg]:shrink-0 aria-disabled:cursor-default aria-disabled:opacity-40',
  {
    variants: {
      surface: {
        viewport: 'size-(--size-control-vp) text-vp-ink hover:bg-vp-line hover:text-vp-strong aria-disabled:hover:bg-transparent aria-pressed:bg-vp-selected/20 aria-pressed:text-vp-strong aria-pressed:inset-ring aria-pressed:inset-ring-vp-selected aria-checked:bg-primary aria-checked:text-primary-foreground aria-checked:hover:bg-primary [&_svg]:size-4',
        panel: 'size-(--size-control-vp) border border-border bg-transparent text-foreground hover:bg-accent aria-disabled:hover:bg-transparent aria-pressed:border-primary aria-pressed:bg-selected aria-pressed:text-selected-foreground aria-checked:border-primary aria-checked:bg-selected aria-checked:text-selected-foreground [&_svg]:size-4',
        ghost: 'size-(--size-control-vp) text-muted-foreground hover:bg-accent hover:text-foreground aria-disabled:hover:bg-transparent aria-pressed:bg-selected aria-pressed:text-selected-foreground [&_svg]:size-4',
      },
    },
    defaultVariants: { surface: 'panel' },
  },
);

export type IconButtonSurface = 'viewport' | 'panel' | 'ghost';

export interface IconButtonProps extends Omit<React.ComponentProps<'button'>, 'children' | 'title'> {
  label: string;
  icon: React.ReactNode;
  keys?: string;
  pressed?: boolean;
  checked?: boolean;
  disabledReason?: string;
  surface?: IconButtonSurface;
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left';
  /** Extra tooltip text after the label (e.g. what Frame acts on). */
  detail?: string;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, keys, pressed, checked, disabledReason, surface = 'panel', tooltipSide = 'bottom', detail, className, onClick, ...props },
  ref,
) {
  const disabled = !!disabledReason;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          data-slot="icon-button"
          data-surface={surface}
          aria-label={label}
          aria-pressed={checked === undefined ? pressed : undefined}
          role={checked !== undefined ? 'radio' : undefined}
          aria-checked={checked}
          aria-keyshortcuts={keys}
          // aria-disabled, not disabled: the tooltip with the reason must still open on hover
          aria-disabled={disabled || undefined}
          className={cn(iconButton({ surface }), className)}
          onClick={(e) => { if (!disabled) onClick?.(e); }}
          {...props}
        >
          {icon}
        </button>
      </TooltipTrigger>
      <TooltipContent side={tooltipSide}>
        {disabled ? `${label}: ${disabledReason}` : detail ? `${label} ${detail}` : label}
        {keys && !disabled && <Kbd>{formatShortcut(keys)}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
});

/**
 * A row or column of controls with one tab stop: arrow keys move between its buttons (WAI-ARIA toolbar).
 * `surface="viewport"` gives the floating cluster look over the 3D view.
 */
export function Toolbar({ label, orientation = 'horizontal', surface = 'panel', className, children, ...props }: {
  label: string;
  orientation?: 'horizontal' | 'vertical';
  surface?: 'panel' | 'viewport';
} & Omit<React.ComponentProps<'div'>, 'role'>) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    props.onKeyDown?.(e);
    const next = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';
    const prev = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
    if (e.key !== next && e.key !== prev && e.key !== 'Home' && e.key !== 'End') return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('button, [role="radio"]')].filter((b) => b.closest('[role="toolbar"]') === e.currentTarget);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === next ? 1 : items.length - 1)) % items.length;
    items[j]?.focus();
  };
  return (
    // The toolbar itself is not a tab stop; its buttons are (arrow keys move between them).
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus
    <div role="toolbar" aria-label={label} aria-orientation={orientation} data-slot="toolbar" data-surface={surface}
      className={cn('flex gap-0.5', orientation === 'vertical' && 'flex-col', surface === 'viewport' && 'vp-cluster', className)}
      {...props} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}
