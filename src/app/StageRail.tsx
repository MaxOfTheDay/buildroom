import type { StageId } from '../core/model/types';
import { STAGES } from '../core/stages/stages';
import { Icon } from '../ui/icons';
import { SeverityIcon } from '../ui/components/severity';
import { useScene } from '../core/model/store';
import { getTechnology } from '../tech';
import { useRelease } from './ValidateSection';
import { useEffect, useRef } from 'react';
import { addShortcut } from './shortcuts';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { Kbd } from '../ui/components/kbd';

type Mark = { severity?: 'error' | 'warning'; text: string };

/**
 * The rail shows where something needs attention (CLAUDE.md §8): a stage with errors or warnings carries the
 * severity shape, nothing else. No counts (the Issues bar holds the count) and no ticks: a mark never claims work
 * that has not happened, and readiness is said once, in the Export header. The tooltip says what the mark means.
 */
export function StageRail({ stage, onStage }: { stage: StageId; onStage(s: StageId): void }) {
  const technology = useScene((s) => s.build.technology);
  const release = useRelease();
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  // the machine is a setting (top-bar picker, Machine details), never a stage
  const shown: StageId[] = (getTechnology(technology)?.stages ?? STAGES.map((st) => st.id)).filter((id) => id !== 'machine' && id !== 'validate');
  const check = (id: string) => release.checks.find((c) => c.id === id)?.issues ?? [];
  const sev = (list: { severity: string }[], text: (n: number, w: string) => string): Mark | undefined => {
    const e = list.filter((i) => i.severity === 'error').length, w = list.filter((i) => i.severity === 'warning').length;
    if (e) return { severity: 'error', text: text(e, 'error') };
    if (w) return { severity: 'warning', text: text(w, 'warning') };
    return undefined;
  };
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const mark = (id: StageId): Mark | undefined => {
    if (!hasParts) return undefined;
    if (id === 'inspect') return sev(check('mesh'), (n, w) => `${plural(n, w)} in the parts`);
    if (id === 'place') return sev(check('placement'), (n, w) => `${plural(n, w)} in placement`);
    return undefined;
  };
  const visible = STAGES.filter((s) => shown.includes(s.id));
  // Alt+1…Alt+n go to the stages in rail order
  const order = useRef(visible);
  order.current = visible;
  useEffect(() => addShortcut((e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return false;
    const n = Number(e.code.startsWith('Digit') ? e.code.slice(5) : NaN);
    const target = order.current[n - 1];
    if (!target) return false;
    onStage(target.id);
    return true;
  }), [onStage]);
  return (
    <nav className="rail" aria-label="Workflow stages">
      {visible.map((s, i) => {
        const m = mark(s.id);
        return (
          <Tooltip key={s.id}>
          <TooltipTrigger asChild>
          <button aria-current={s.id === stage ? 'page' : undefined} onClick={() => onStage(s.id)} aria-keyshortcuts={`Alt+${i + 1}`}>
            <Icon name={s.id} size={22} />
            {s.label}
            {m?.severity && <span className="rail-mark" role="img" aria-label={m.text}><SeverityIcon severity={m.severity} decorative className="size-3.5" /></span>}
          </button>
          </TooltipTrigger>
          <TooltipContent side="right">{s.label}{m ? `: ${m.text}` : ''}<Kbd>Alt+{i + 1}</Kbd></TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
