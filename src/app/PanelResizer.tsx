import { useEffect, useState } from 'react';
import { PanelRightOpen } from 'lucide-react';

const KEY = 'buildroom.panel';
const MIN = 300, MAX = 560, DEFAULT = 360;
type PanelState = { width: number; collapsed: boolean };
const load = (): PanelState => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? ''); if (typeof v.width === 'number') return { width: Math.min(MAX, Math.max(MIN, v.width)), collapsed: !!v.collapsed }; } catch { /* first visit */ }
  return { width: DEFAULT, collapsed: false };
};

/** Panel width (remembered) and collapse. The handle drags, arrow keys step 20 px, Enter or a double-click collapses. */
export function usePanelSize() {
  const [state, setState] = useState(load);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(state)); }, [state]);
  return [state, setState] as const;
}

export function PanelHandle({ state, set }: { state: PanelState; set(s: PanelState): void }) {
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = state.width;
    const move = (ev: PointerEvent) => set({ width: Math.min(MAX, Math.max(MIN, w0 + (x0 - ev.clientX))), collapsed: false });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="panel-handle" role="separator" aria-orientation="vertical" aria-label="Resize the panel (Enter hides it)" tabIndex={0}
      aria-valuenow={state.width} aria-valuemin={MIN} aria-valuemax={MAX} onPointerDown={onDown}
      onDoubleClick={() => set({ ...state, collapsed: true })}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') set({ width: Math.min(MAX, state.width + 20), collapsed: false });
        else if (e.key === 'ArrowRight') set({ width: Math.max(MIN, state.width - 20), collapsed: false });
        else if (e.key === 'Enter') set({ ...state, collapsed: true });
        else return;
        e.preventDefault();
      }} />
  );
}

export function PanelReopen({ onOpen }: { onOpen(): void }) {
  return <button className="panel-reopen" aria-label="Show the panel" aria-expanded={false} title="Show the panel" onClick={onOpen}><PanelRightOpen /></button>;
}
