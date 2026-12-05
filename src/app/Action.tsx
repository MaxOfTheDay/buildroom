import type * as React from 'react';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { formatShortcut } from './palette-format';

type Props = React.ComponentProps<typeof Button> & {
  /** Tooltip text; the button's own text stays the accessible name. */
  tip: string;
  /** Shortcut in palette notation ('Mod+D', 'Delete', 'L'), shown as a key chip in the tooltip. */
  keys?: string;
};

/**
 * A panel action: leading icon + verb, with the explanation and the shortcut in a tooltip
 * (design system: shortcuts are shown one way, as key chips in tooltips and the palette).
 */
export function Action({ tip, keys, children, disabled, ...rest }: Props) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={disabled ? 0 : -1} className="inline-flex rounded-md">
          <Button disabled={disabled} aria-keyshortcuts={keys ? keys.replace('Mod+', 'Control+') : undefined} {...rest}>{children}</Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{tip}{keys && <Kbd>{formatShortcut(keys)}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}
