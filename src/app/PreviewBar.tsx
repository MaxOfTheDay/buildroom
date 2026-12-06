import { useScene } from '../core/model/store';
import { applyPreview, cancelPreview } from '../core/commands/preview';
import { Button } from '../ui/components/button';
import { useDrawerRequest } from './drawer';
import { TOOL_COMMAND } from './tool-preview';
import { OffscreenShow } from './OffscreenShow';

/**
 * Shown while a command preview is on screen: Apply commits, Cancel restores. A part tool's own preview is applied
 * from its ToolPanel instead, so the bar stays away then (one Apply in view).
 */
export function PreviewBar() {
  const p = useScene((s) => s.preview);
  const { tool } = useDrawerRequest();
  if (!p || (tool && p.commandId === TOOL_COMMAND[tool])) return null;
  return (
    <div className="preview-bar" role="status">
      <span>{p.message ?? (p.loading ? `Preparing ${p.label.toLowerCase()} preview…` : `Previewing ${p.label.toLowerCase()}. Green shows what is added.`)}</span>
      <OffscreenShow />
      <Button size="sm" variant="primary" disabled={p.loading} onClick={() => void applyPreview()}>Apply</Button>
      <Button size="sm" variant="outline" onClick={cancelPreview}>Cancel</Button>
    </div>
  );
}
