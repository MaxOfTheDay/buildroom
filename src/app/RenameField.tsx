import { useEffect, useRef } from 'react';
import { run, useScene } from '../core/model/store';
import { stopRename } from './drawer';

/** Inline name editor: Enter or leaving the field keeps the name (one undo step), Esc cancels. */
export function RenameField({ partId, className }: { partId: string; className?: string }) {
  const name = useScene((s) => s.build.parts[partId]?.name ?? '');
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const commit = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    const v = ref.current?.value ?? '';
    stopRename();
    if (keep && v.trim() && v.trim() !== name) void run('parts.rename', { partId, name: v });
  };
  return (
    <input ref={ref} className={`rename-field ${className ?? ''}`} defaultValue={name} aria-label="Part name" maxLength={120}
      onKeyDown={(e) => {
        e.stopPropagation(); // typing a name never triggers viewport shortcuts
        if (e.key === 'Enter') commit(true);
        else if (e.key === 'Escape') commit(false);
      }}
      onBlur={() => commit(true)} />
  );
}
