import { useEffect, useState } from 'react';
import { Check, Info, Undo2, X } from 'lucide-react';
import { useScene, undoResult, scene } from '../core/model/store';
import { Button } from '../ui/components/button';
import { SeverityIcon } from '../ui/components/severity';

/** How long a result stays: longer when it offers a choice (Start new, Add its parts instead), paused while pointed at or focused. */
const SHOW_MS = 6000;
const SHOW_ACTION_MS = 15000;

/**
 * Over the viewport, where the user is looking: a failed command, save or preview (stays until dismissed or the
 * next attempt) and the confirmation of a finished command ("Repair 2 parts") with Undo. Both regions stay
 * mounted, so screen readers hear each message too (errors assertively).
 */
export function ResultToast() {
  const result = useScene((s) => s.result);
  const error = useScene((s) => s.error);
  const [shown, setShown] = useState<number>();
  const [held, setHeld] = useState(false);
  useEffect(() => { if (result) setShown(result.id); }, [result]);
  useEffect(() => {
    if (!result || shown !== result.id || held) return;
    const t = setTimeout(() => setShown((s) => (s === result.id ? undefined : s)), result.action ? SHOW_ACTION_MS : SHOW_MS);
    return () => clearTimeout(t);
  }, [result, shown, held]);
  const visible = result && shown === result.id;
  const hold = { onPointerEnter: () => setHeld(true), onPointerLeave: () => setHeld(false), onFocus: () => setHeld(true), onBlur: () => setHeld(false) };
  return (
    <div className="vp-toast-region">
      <div role="alert">
        {error && (
          <div className="vp-toast error">
            <SeverityIcon severity="error" className="size-4" />
            <span className="selectable">{error}</span>
            <Button size="icon-xs" variant="ghost" className="text-vp-ink hover:bg-vp-line hover:text-white" aria-label="Dismiss" onClick={() => scene.setState({ error: undefined })}><X /></Button>
          </div>
        )}
      </div>
      <div role="status" aria-live="polite">
        {visible && (
          <div className="vp-toast" {...hold}>
            {result.tone === 'info' ? <Info className="size-4" aria-hidden="true" /> : <Check className="size-4 text-good" aria-hidden="true" />}
            <span>{result.text}</span>
            {result.undoable !== false && <Button size="xs" variant="ghost" className="text-vp-ink hover:bg-vp-line hover:text-white" onClick={() => undoResult(result.id)}><Undo2 />Undo</Button>}
            {result.action && <Button size="xs" variant="ghost" className="text-vp-ink hover:bg-vp-line hover:text-white" onClick={() => { setShown(undefined); setHeld(false); result.action!.run(); }}>{result.action.label}</Button>}
          </div>
        )}
      </div>
    </div>
  );
}
