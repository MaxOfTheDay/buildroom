import { Moon, Redo2, Sun, Undo2 } from 'lucide-react';
import { Icon } from '../ui/icons';
import { useScene, undo, redo, setStage } from '../core/model/store';
import { MachineButton } from './MachinePicker';
import { BuildMetrics } from './BuildMetrics';
import { openPalette } from './CommandPalette';
import { useTheme } from '../ui/theme';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = mac ? '⌘' : 'Ctrl+';

/** Icon button with a tooltip that also works while the button is disabled (the span takes the hover). */
function IconAction({ label, tip, keys, disabled, onClick, children }: { label: string; tip: string; keys?: string; disabled?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={disabled ? 0 : -1} className="inline-flex rounded-md">
          <Button variant="outline" size="icon" aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{tip}{keys && <Kbd>{keys}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}

export function TopBar() {
  const canUndo = useScene((s) => s.canUndo);
  const canRedo = useScene((s) => s.canRedo);
  const labels = useScene((s) => s.historyLabels);
  const lastDone = [...labels].reverse().find((l) => !l.undone)?.label;
  const nextRedo = labels.find((l) => l.undone)?.label;
  const [theme, setTheme] = useTheme();
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  const other = theme === 'dark' ? 'light' : 'dark';
  return (
    <header className="topbar">
      <div className="brand"><Icon name="logo" size={22} color="var(--accent-text)" />Buildroom</div>
      <div className="divider" />
      <div className="buildname"><b>Untitled build</b><span>Not saved</span></div>
      <MachineButton />
      <BuildMetrics />
      <div className="spacer" />
      <Button variant="secondary" className="min-w-[220px] justify-between text-muted-foreground" onClick={openPalette} aria-keyshortcuts="Control+K Meta+K">Search commands<Kbd>{MOD}K</Kbd></Button>
      <IconAction label="Undo" tip={lastDone ? `Undo ${lastDone}` : 'Nothing to undo'} keys={canUndo ? `${MOD}Z` : undefined} disabled={!canUndo} onClick={undo}><Undo2 /></IconAction>
      <IconAction label="Redo" tip={nextRedo ? `Redo ${nextRedo}` : 'Nothing to redo'} keys={canRedo ? `${MOD}Shift+Z` : undefined} disabled={!canRedo} onClick={redo}><Redo2 /></IconAction>
      <IconAction label={`Switch to ${other} theme`} tip={`Switch to ${other} theme`} onClick={() => setTheme(other)}>{theme === 'dark' ? <Sun /> : <Moon />}</IconAction>
      <Button variant="outline" disabled={!hasParts} onClick={() => setStage('export')}>Export</Button>
    </header>
  );
}
