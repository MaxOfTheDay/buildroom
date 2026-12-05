import { Icon } from '../ui/icons';

export function TopBar() {
  return (
    <header className="topbar">
      <div className="brand"><Icon name="logo" size={22} color="var(--accent)" />Buildroom</div>
      <div className="divider" />
      <div className="buildname"><b>Untitled build</b><span>Not saved</span></div>
      <button className="btn machine-btn" disabled><b>No machine</b><Icon name="chevron" size={14} color="var(--muted)" /></button>
      <div className="spacer" />
      <button className="btn ghost" disabled style={{ minWidth: 220 }}>Search commands<span className="kbd" style={{ marginLeft: 'auto' }}>⌘K</span></button>
      <button className="btn icon" aria-label="Undo" disabled><Icon name="undo" size={16} /></button>
      <button className="btn icon" aria-label="Redo" disabled><Icon name="redo" size={16} /></button>
      <button className="btn" disabled>Export</button>
    </header>
  );
}
