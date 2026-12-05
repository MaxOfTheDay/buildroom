import { useEffect, useState } from 'react';
import { Check, Undo2 } from 'lucide-react';
import { useScene, undoResult } from '../core/model/store';
import { Button } from '../ui/components/button';

const SHOW_MS = 6000;

/**
 * Confirms a finished command ("Repair 2 parts") with Undo, over the viewport. The container is a polite
 * live region that stays mounted, so screen readers hear each result too.
 */
export function ResultToast() {
  const result = useScene((s) => s.result);
  const [shown, setShown] = useState<number>();
  useEffect(() => {
    if (!result) return;
    setShown(result.id);
    const t = setTimeout(() => setShown((s) => (s === result.id ? undefined : s)), SHOW_MS);
    return () => clearTimeout(t);
  }, [result]);
  const visible = result && shown === result.id;
  return (
    <div className="vp-toast-region" role="status" aria-live="polite">
      {visible && (
        <div className="vp-toast">
          <Check className="size-4 text-good" aria-hidden="true" />
          <span>{result.text}</span>
          {result.undoable !== false && <Button size="xs" variant="ghost" className="text-vp-ink hover:bg-vp-line hover:text-white" onClick={() => undoResult(result.id)}><Undo2 />Undo</Button>}
          {result.action && <Button size="xs" variant="ghost" className="text-vp-ink hover:bg-vp-line hover:text-white" onClick={() => { setShown(undefined); result.action!.run(); }}>{result.action.label}</Button>}
        </div>
      )}
    </div>
  );
}
