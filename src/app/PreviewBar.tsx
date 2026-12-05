import { useScene } from '../core/model/store';
import { applyPreview, cancelPreview } from '../core/commands/preview';

/** Shown while a command preview is on screen: Apply commits, Cancel restores. */
export function PreviewBar() {
  const p = useScene((s) => s.preview);
  if (!p) return null;
  return (
    <div className="preview-bar" role="status">
      <span>{p.loading ? `Preparing ${p.label.toLowerCase()} preview…` : `Previewing ${p.label.toLowerCase()}. Green shows what is added.`}</span>
      <button className="btn primary small-primary" disabled={p.loading} onClick={() => void applyPreview()}>Apply</button>
      <button className="btn small" onClick={cancelPreview}>Cancel</button>
    </div>
  );
}
