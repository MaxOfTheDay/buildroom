import { Icon } from '../ui/icons';
import { useScene, undo, redo } from '../core/model/store';
import { MachineButton } from './MachinePicker';
import { BuildMetrics } from './BuildMetrics';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = mac ? '⌘' : 'Ctrl+';

export function TopBar() {
  const canUndo = useScene((s) => s.canUndo);
  const canRedo = useScene((s) => s.canRedo);
  const labels = useScene((s) => s.historyLabels);
  const lastDone = [...labels].reverse().find((l) => !l.undone)?.label;
  const nextRedo = labels.find((l) => l.undone)?.label;
  return (
    <header className="topbar">
      <div className="brand"><Icon name="logo" size={22} color="var(--accent)" />Buildroom</div>
      <div className="divider" />
      <div className="buildname"><b>Untitled build</b><span>Not saved</span></div>
      <MachineButton />
      <BuildMetrics />
      <div className="spacer" />
      <button className="btn ghost" disabled style={{ minWidth: 220 }}>Search commands<span className="kbd" style={{ marginLeft: 'auto' }}>⌘K</span></button>
      <button className="btn icon" aria-label="Undo" title={lastDone ? `Undo ${lastDone} (${MOD}Z)` : 'Nothing to undo'} disabled={!canUndo} onClick={undo}><Icon name="undo" size={16} /></button>
      <button className="btn icon" aria-label="Redo" title={nextRedo ? `Redo ${nextRedo} (${MOD}Shift+Z)` : 'Nothing to redo'} disabled={!canRedo} onClick={redo}><Icon name="redo" size={16} /></button>
      <button className="btn" disabled>Export</button>
    </header>
  );
}
