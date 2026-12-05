import { useScene } from '../core/model/store';
import { applyPreview, cancelPreview } from '../core/commands/preview';
import { Button } from '../ui/components/button';

/** Shown while a command preview is on screen: Apply commits, Cancel restores. */
export function PreviewBar() {
  const p = useScene((s) => s.preview);
  if (!p) return null;
  return (
    <div className="preview-bar" role="status">
      <span>{p.message ?? (p.loading ? `Preparing ${p.label.toLowerCase()} preview…` : `Previewing ${p.label.toLowerCase()}. Green shows what is added.`)}</span>
      <Button size="sm" variant="primary" disabled={p.loading} onClick={() => void applyPreview()}>Apply</Button>
      <Button size="sm" variant="outline" onClick={cancelPreview}>Cancel</Button>
    </div>
  );
}
