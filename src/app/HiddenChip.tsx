import { EyeOff } from 'lucide-react';
import { useScene } from '../core/model/store';
import { showAll, useVisibility } from '../core/model/visibility';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { formatShortcut } from './palette-format';

/**
 * While any copy is hidden the viewport says so, with the way back: "3 hidden · Show all". Hidden copies are
 * still in the build (checks and export count them), so they must never be lost from sight without a trace.
 */
export function HiddenChip() {
  const instances = useScene((s) => s.build.instances);
  const hidden = useVisibility((s) => s.hidden);
  const n = [...hidden].filter((id) => instances[id]).length;
  if (!n) return null;
  return (
    <output className="vp-cluster vp-hidden">
      <EyeOff className="size-3.5" aria-hidden />
      <span>{n} hidden</span>
      <Tooltip>
        <TooltipTrigger asChild><Button variant="ghost" size="xs" onClick={showAll}>Show all</Button></TooltipTrigger>
        <TooltipContent side="bottom">Show every hidden copy<Kbd>{formatShortcut('Alt+H')}</Kbd></TooltipContent>
      </Tooltip>
    </output>
  );
}
