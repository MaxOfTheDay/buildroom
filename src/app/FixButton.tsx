import { useEffect, useRef } from 'react';
import { Button } from '../ui/components/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { hover, setHover } from '../core/model/hover';
import { count } from '../core/model/diff';
import type { FixTarget } from '../core/issues/fix-target';
import { startPreview } from '../core/commands/preview';
import { run, select } from '../core/model/store';
import { askFileUnits } from './drawer';

type Props = Omit<React.ComponentProps<typeof Button>, 'onClick'> & {
  target: FixTarget;
  run(): void;
  /** Extra line under the parts, e.g. "Opens a preview first." */
  note?: string;
  /** Leave the hover card out (the row beside the button already names its one part). */
  plain?: boolean;
};

/**
 * A button that fixes something for the user, saying what it touches before it is pressed (docs/design-system.md,
 * "Fix buttons"): pointing at it or tabbing to it lights every copy it will change, in the 3D view and the parts
 * list; its card lists each part with what it gets. The label (children, default `target.label`) names the target.
 */
export function FixButton({ target, run, note, plain, children, ...props }: Props) {
  const mine = useRef<readonly string[] | undefined>(undefined);
  const on = () => { mine.current = target.instanceIds; setHover({ targets: target.instanceIds }); };
  const off = () => { if (mine.current && hover.getState().targets === mine.current) setHover({}); mine.current = undefined; };
  // the button can go away under the pointer (the fix ran, the stage changed): don't leave its copies lit
  useEffect(() => off, []);
  const button = (
    <Button {...props} data-fix={target.commandId} onPointerEnter={on} onPointerLeave={off} onFocus={on} onBlur={off}
      onClick={() => { off(); run(); }}>
      {children ?? target.label}
    </Button>
  );
  if (plain) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-80 text-left" data-slot="fix-card">
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {target.lines.map((l) => (
            <li key={l.partId}><span className="font-semibold">{l.name}{l.copies > 1 ? ` ×${l.copies}` : ''}</span><span className="block opacity-75">{l.what}</span></li>
          ))}
        </ul>
        {note && <p className="m-0 mt-1 opacity-75">{note}</p>}
      </TooltipContent>
    </Tooltip>
  );
}

/** "all 3 copies" for a shape fix that reaches more copies than the one picked; nothing otherwise. */
export const reachNote = (copies: number, picked: number) => (copies > picked && copies > 1 ? (copies === 2 ? 'both copies' : `all ${count(copies, 'copy', 'copies')}`) : '');

/**
 * Run a fix on exactly its target: Repair and nests open their preview, a drop runs at once (toast with Undo), file
 * units are asked on the part's card. Never by changing the selection, except to show the card units are asked on.
 */
export function runFix(t: FixTarget) {
  switch (t.commandId) {
    case 'parts.repair': return void startPreview('parts.repair', { partIds: t.partIds });
    case 'build.autoNest': return void startPreview('build.autoNest', { ids: t.instanceIds });
    case 'instances.dropCopies': return void run('instances.dropCopies', { ids: t.instanceIds });
    case 'parts.setUnits': select(t.instanceIds); askFileUnits(); return;
  }
}

/**
 * Handlers for a bulk button that isn't a FixButton (the Place panel's Nest all, Nest selected, Arrange): pointing at
 * it or focusing it lights the copies it moves, like a fix.
 */
export function lights(ids: readonly string[]) {
  const on = () => setHover({ targets: ids });
  const off = () => { if (hover.getState().targets === ids) setHover({}); };
  return { onPointerEnter: on, onPointerLeave: off, onFocus: on, onBlur: off, onClickCapture: off };
}
