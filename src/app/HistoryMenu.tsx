import { useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowDownToDot, ArrowDownToLine, Copy, FilePlus, FileUp, FolderOpen, Hash, History, LayoutGrid, Lock, Move, Pencil, RotateCw, Ruler, Scissors, Server, SlidersHorizontal, Tag, Trash2, Wrench } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { Icon, type IconName } from '../ui/icons';
import { formatShortcut } from '../ui/shortcut';
import { announceJump, goToHistory, historyIndex, scene, useScene, type HistoryRow } from '../core/model/store';
import { baseLabel } from '../core/commands/history';
import { hover, setHover } from '../core/model/hover';
import { HISTORY_KEYS, setHistoryOpen, useHistoryOpen } from './history-menu';

/** Each step's icon: the one its action wears in the strip, card and menus, so the list reads like the toolbar. */
const ICONS: Record<string, LucideIcon | IconName> = {
  'parts.import': FileUp, 'build.open': FolderOpen, 'build.new': FilePlus, 'build.rename': Pencil, 'parts.rename': Pencil,
  'parts.setQuantity': Hash, 'parts.setUnits': Ruler, 'parts.repair': Wrench, 'parts.scale': 'scale', 'parts.cut': Scissors,
  'instances.label': Tag, 'instances.move': Move, 'instances.rotate': RotateCw, 'instances.scale': 'scale', 'instances.turn': RotateCw,
  'instances.layFlat': ArrowDownToDot, 'instances.dropToFloor': ArrowDownToLine, 'instances.dropCopies': ArrowDownToLine,
  'instances.duplicate': Copy, 'instances.delete': Trash2, 'instances.setLocked': Lock, 'instances.arrange': LayoutGrid,
  'build.autoNest': LayoutGrid, 'build.setSettings': SlidersHorizontal, 'machine.select': Server, 'machine.setBuildVolume': Server,
};
function StepIcon({ commandId }: { commandId?: string }) {
  const I = (commandId && ICONS[commandId]) || History;
  return typeof I === 'string' ? <Icon name={I} size={16} /> : <I />;
}

/** Today's steps by time, older ones with the date. */
const when = (t: number) => {
  const d = new Date(t), now = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
};

/**
 * History lives behind the undo buttons: newest first, with an icon and time per step. The current state is the
 * selected row ("Now"); steps after it are dimmed under "Undone" (Redo brings them back). Choosing a row goes to just
 * after that step and keeps the list open, ↑/↓ step through, Enter or Esc closes. Pointing at a row lights the copies
 * that step added or changed. A jump of more than one step says where the build is when the list closes.
 */
export function HistoryMenu() {
  const labels = useScene((s) => s.historyLabels);
  const base = useScene((s) => s.historyBase);
  const open = useHistoryOpen();
  const done = labels.filter((l) => !l.undone).length;
  const openedAt = useRef(0);
  const lit = useRef<readonly string[] | undefined>(undefined);
  const content = useRef<HTMLDivElement>(null);
  const rows = labels.map((l, i) => ({ ...l, value: i + 1 })).reverse();
  const undone = rows.filter((r) => r.undone), applied = rows.filter((r) => !r.undone);

  const light = (r?: HistoryRow) => {
    const b = scene.getState().build;
    const ids = r ? r.ids.filter((id) => b.instances[id]) : [];
    if (!ids.length) { unlight(); return; }
    lit.current = ids; setHover({ targets: ids });
  };
  const unlight = () => { if (lit.current && hover.getState().targets === lit.current) setHover({}); lit.current = undefined; };

  const onOpenChange = (next: boolean) => {
    if (next) openedAt.current = historyIndex();
    else { unlight(); announceJump(openedAt.current); }
    setHistoryOpen(next);
  };
  // opened from the palette or the key: remember where it started too
  useEffect(() => { if (open) openedAt.current = historyIndex(); }, [open]);

  const focusRow = (value: number) => requestAnimationFrame(() => content.current?.querySelector<HTMLElement>(`[data-step="${value}"]`)?.focus());
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const target = Math.max(0, Math.min(labels.length, historyIndex() + (e.key === 'ArrowUp' ? 1 : -1)));
      goToHistory(target);
      focusRow(target);
    } else if (e.key === 'Enter') { e.preventDefault(); onOpenChange(false); }
  };

  const row = (r: { label: string; undone: boolean; commandId?: string; at?: number; value: number; ids?: string[] }) => {
    const now = r.value === done;
    return (
      <DropdownMenuRadioItem key={r.value} value={String(r.value)} data-step={r.value} data-now={now || undefined} data-undone={r.undone || undefined}
        className="history-row" indicator={false} onSelect={(e) => { e.preventDefault(); goToHistory(r.value); }}
        onPointerEnter={() => light(r as HistoryRow)} onPointerLeave={unlight} onFocus={() => light(r as HistoryRow)}>
        <span className="history-icon"><StepIcon commandId={r.commandId} /></span>
        <span className="history-label">{r.label}</span>
        {now && <span className="history-now">Now</span>}
        {r.at !== undefined && <span className="history-time">{when(r.at)}</span>}
      </DropdownMenuRadioItem>
    );
  };

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={labels.length ? -1 : 0} className="inline-flex rounded-md">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="History" disabled={!labels.length}><History /></Button>
            </DropdownMenuTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent>{labels.length ? 'History' : 'No history yet'}{labels.length > 0 && <Kbd>{formatShortcut(HISTORY_KEYS)}</Kbd>}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent ref={content} align="end" className="history-menu" aria-label="History, newest first" onKeyDown={onKeyDown}>
        <DropdownMenuRadioGroup value={String(done)}>
          {undone.length > 0 && <DropdownMenuLabel className="history-divider">Undone: Redo brings these back</DropdownMenuLabel>}
          {undone.map(row)}
          {undone.length > 0 && <DropdownMenuLabel className="history-divider">Done</DropdownMenuLabel>}
          {applied.map(row)}
          {row({ label: baseLabel(base, base.trimmed), undone: false, at: base.trimmed ? undefined : base.at, value: 0 })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
