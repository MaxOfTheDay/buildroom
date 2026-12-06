import { Info } from 'lucide-react';
import { cn } from '@/ui/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/tooltip';

/**
 * The explanation behind a control, one hover or focus away: panels show labels, numbers and buttons;
 * the why lives here. `corner` pins it to the top right of its section.
 */
export function Hint({ children, corner = false, label = 'More about this', className }: { children: React.ReactNode; corner?: boolean; label?: string; className?: string }) {
  return (
    // the only hoverable tooltip: an explanation the reader may move onto to keep open (WCAG 1.4.13)
    <Tooltip disableHoverableContent={false}>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} className={cn('hint', corner && 'hint-corner', className)}><Info /></button>
      </TooltipTrigger>
      <TooltipContent className="pointer-events-auto max-w-64 text-pretty">{children}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The explanation on the words it explains (a field label, a check's title): a faint dotted underline, the tooltip on
 * hover or keyboard focus. The default for a hint; the ⓘ button (`Hint`) stays for jargon that needs flagging.
 */
export function HintText({ children, hint, className, ...rest }: { hint: React.ReactNode } & React.ComponentProps<'button'>) {
  return <HintOn hint={hint}><button type="button" className={cn('hint-text', className)} {...rest}>{children}</button></HintOn>;
}

/** A hint on an element that is already focusable (a row's title button): the same tooltip, no underline. */
export function HintOn({ hint, children }: { hint?: React.ReactNode; children: React.ReactElement }) {
  if (!hint) return children;
  return (
    <Tooltip disableHoverableContent={false}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="pointer-events-auto max-w-64 text-pretty">{hint}</TooltipContent>
    </Tooltip>
  );
}
