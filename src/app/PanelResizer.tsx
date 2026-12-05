import { PanelRightOpen } from 'lucide-react';

/** The thin strip a hidden context panel leaves behind; sizing and hiding are in Pane.tsx. */
export function PanelReopen({ onOpen }: { onOpen(): void }) {
  return <button className="panel-reopen" aria-label="Show the panel" aria-expanded={false} title="Show the panel" onClick={onOpen}><PanelRightOpen /></button>;
}
