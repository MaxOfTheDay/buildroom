import { useScene } from '../core/model/store';
import { applyPreview, cancelPreview, previewNothingTicked, togglePreviewItem } from '../core/commands/preview';
import { setHover, hover } from '../core/model/hover';
import type { PreviewItem } from '../core/model/types';
import { Button } from '../ui/components/button';
import { ListRow, RowList } from '../ui/components/list-row';
import { CheckIcon } from 'lucide-react';
import { useDrawerRequest } from './drawer';
import { TOOL_COMMAND } from './tool-preview';
import { OffscreenShow } from './OffscreenShow';

/**
 * Shown while a command preview is on screen: Apply commits, Cancel restores. A part tool's own preview is applied
 * from its ToolPanel instead, so the bar stays away then (one Apply in view). A fix that changes several parts lists
 * them, each with what changes on it (fix buttons rule 4): pointing at one lights its copies, unticking one leaves it
 * out of the fix.
 */
export function PreviewBar() {
  const p = useScene((s) => s.preview);
  const { tool } = useDrawerRequest();
  if (!p || (tool && p.commandId === TOOL_COMMAND[tool])) return null;
  const items = p.items && p.items.length > 1 ? p.items : undefined;
  const none = previewNothingTicked(p);
  return (
    <div className={`preview-bar${items ? ' has-items' : ''}`} role="status">
      <span className="preview-message">{p.message ?? (p.loading ? `Preparing ${p.label.toLowerCase()} preview…` : `Previewing ${p.label.toLowerCase()}.`)}</span>
      {items && <PreviewItems items={items} />}
      <div className="preview-actions">
        <OffscreenShow />
        <Button size="sm" variant="primary" disabled={p.loading || none} onClick={() => void applyPreview()}>Apply</Button>
        <Button size="sm" variant="outline" onClick={cancelPreview}>Cancel</Button>
      </div>
    </div>
  );
}

const light = (ids: readonly string[] | undefined) => setHover(ids ? { targets: ids } : {});
const unlight = (ids: readonly string[]) => { if (hover.getState().targets === ids) setHover({}); };

function PreviewItems({ items }: { items: PreviewItem[] }) {
  // rows (design-system "Rows"): a click anywhere on one ticks or unticks it; its tick is the keyboard path
  return (
    <RowList className="preview-items" aria-label="Parts this fix changes">
      {items.map((i) => (
        <ListRow key={i.id} data-on={i.on} onActivate={() => togglePreviewItem(i.id)}
          onPointerEnter={() => light(i.copies)} onPointerLeave={() => unlight(i.copies)}>
          <Button variant="row" size="inline" data-row-main aria-pressed={i.on}
            onFocus={() => light(i.copies)} onBlur={() => unlight(i.copies)}>
            <span className="tick" aria-hidden>{i.on && <CheckIcon />}</span>
            <span className="name">{i.name}</span>
          </Button>
          <span className="change">{i.on ? i.change : 'left as it is'}</span>
        </ListRow>
      ))}
    </RowList>
  );
}
