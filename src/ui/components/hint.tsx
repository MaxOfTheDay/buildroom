import { Info } from 'lucide-react';
import { cn } from '@/ui/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/tooltip';

/**
 * The explanation behind a control, one hover or focus away: panels show labels, numbers and buttons;
 * the why lives here. `corner` pins it to the top right of its section.
 */
export function Hint({ children, corner = false, label = 'More about this', className }: { children: React.ReactNode; corner?: boolean; label?: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} className={cn('hint', corner && 'hint-corner', className)}><Info /></button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64 text-pretty">{children}</TooltipContent>
    </Tooltip>
  );
}
