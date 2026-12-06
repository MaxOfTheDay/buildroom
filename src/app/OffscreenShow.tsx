import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { showPreview, usePreviewInView } from './preview-view';

/**
 * Says when the preview on screen happens out of view and offers to show it ("Off screen · Show F"); nothing while
 * all of it is in view. The camera moves only on Show or F (calm convention 5).
 */
export function OffscreenShow() {
  const where = usePreviewInView();
  if (!where || where === 'in') return null;
  return (
    <span className="preview-offscreen" data-offscreen={where}>
      <span>{where === 'out' ? 'Off screen' : 'Partly off screen'}</span>
      <Button size="sm" variant="ghost" aria-keyshortcuts="F" onClick={() => showPreview()}>Show <Kbd>F</Kbd></Button>
    </span>
  );
}
