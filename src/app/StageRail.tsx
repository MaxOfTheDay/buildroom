import type { StageId } from '../core/model/types';
import { STAGES } from '../core/stages/stages';
import { Icon } from '../ui/icons';
import { Check } from 'lucide-react';
import { SeverityCount } from '../ui/components/severity';
import { useScene } from '../core/model/store';
import { getTechnology } from '../tech';
import { useRelease } from './ValidateSection';
import { effectiveVolume } from '../machines';
import { useEffect, useRef } from 'react';
import { addShortcut } from './shortcuts';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { Kbd } from '../ui/components/kbd';

type Mark = { severity?: 'error' | 'warning'; count?: number; ok?: boolean; text: string };

/**
 * The rail shows what still blocks release (CLAUDE.md §8): each stage carries its own state, with the severity
 * shape from the design system rather than a coloured dot. The status line text doubles as the tooltip.
 */
export function StageRail({ stage, onStage }: { stage: StageId; onStage(s: StageId): void }) {
  const nParts = useScene((s) => Object.keys(s.build.parts).length);
  const technology = useScene((s) => s.build.technology);
  const release = useRelease();
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  const volumeKnown = useScene((s) => effectiveVolume(s.machine, s.build.machineOverrides.buildVolume).known);
  // Machine is a setting (top bar picker), not a step: it shows in the rail only while the volume is unknown
  const shown = (getTechnology(technology)?.stages ?? STAGES.map((st) => st.id)).filter((id) => id !== 'machine' || !volumeKnown || stage === 'machine');
  const check = (id: string) => release.checks.find((c) => c.id === id)?.issues ?? [];
  const sev = (list: { severity: string }[], text: (n: number, w: string) => string): Mark | undefined => {
    const e = list.filter((i) => i.severity === 'error').length, w = list.filter((i) => i.severity === 'warning').length;
    if (e) return { severity: 'error', count: e, text: text(e, 'error') };
    if (w) return { severity: 'warning', count: w, text: text(w, 'warning') };
    return undefined;
  };
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const mark = (id: StageId): Mark | undefined => {
    if (id === 'machine') return volumeKnown ? undefined : { severity: 'warning', count: 1, text: 'Build volume unknown' };
    if (id === 'import') return nParts ? { count: nParts, text: plural(nParts, 'part') } : undefined;
    if (!hasParts) return undefined;
    if (id === 'inspect') return sev(check('mesh'), (n, w) => `${plural(n, w)} in the parts`) ?? { ok: true, text: 'Every part is ready' };
    if (id === 'place') return sev(check('placement'), (n, w) => `${plural(n, w)} in placement`) ?? (release.running ? undefined : { ok: true, text: 'No overlaps' });
    if (id === 'validate') return release.ready ? { ok: true, text: 'Ready to export' } : release.running ? undefined : { severity: 'error', count: release.errors, text: `${plural(release.errors, 'error')} block release` };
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
            {m?.severity && <SeverityCount severity={m.severity} count={m.count ?? 0} className="rail-mark" />}
            {m?.ok && <span className="rail-mark ok" role="img" aria-label={m.text}><Check className="size-3" strokeWidth={3} /></span>}
            {m && !m.severity && !m.ok && m.count !== undefined && <span className="rail-mark n" aria-label={m.text}>{m.count}</span>}
          </button>
          </TooltipTrigger>
          <TooltipContent side="right">{s.label}{m ? `: ${m.text}` : ''}<Kbd>Alt+{i + 1}</Kbd></TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
