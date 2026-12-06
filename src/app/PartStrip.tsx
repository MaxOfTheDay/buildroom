import { Button } from '../ui/components/button';
import { IconButton, Toolbar } from '../ui/components/icon-button';
import type { Tool } from './drawer';
import { CARD_ACTIONS, EXCLUSIVE_GROUPS, actionContext, actionIcon, actionsIn, actionState, getAction, labelOf, runAction, useActionContext, type Action, type ActionContext } from './actions';

/** A part tool's title for the tool header, from the action registry. */
export const toolLabel = (t: Tool) => labelOf(getAction(`tool.${t}`), actionContext());
/** Whether a part tool applies to this stage and selection (the part inspector shows it only then). */
export const toolApplies = (t: Tool) => actionState(`tool.${t}`).visible;

/**
 * Modes only, anchored at the viewport's left edge: what a drag does (Select, Move, Rotate) and the part tools
 * that open in the part inspector with a live preview (Scale, Cut, Label). Tools that do not apply are hidden, not greyed.
 * Instant actions live on the part card (`PartActions`) and in the right-click menu. All from src/app/actions.ts.
 */
export function PartStrip() {
  const c = useActionContext();
  return (
    <Toolbar surface="viewport" orientation="vertical" label="Part tools" className="vp-tools">
      {[...actionsIn('mode'), ...actionsIn('tool')].map((a) => <ActionButton key={a.id} action={a} c={c} surface="viewport" tooltipSide="right" />)}
    </Toolbar>
  );
}

/** Things done to the selection at once (with undo; Repair previews), on the part card. */
export function PartActions({ omit = [] }: { omit?: string[] } = {}) {
  const c = useActionContext();
  const shown = CARD_ACTIONS.filter((id) => !omit.includes(id)).map(getAction).filter((a) => actionState(a.id, c).visible);
  if (!shown.length) return null;
  return (
    <Toolbar label="Part actions" className="part-actions">
      {shown.map((a) => a.id === 'part.repair'
        ? <Button key={a.id} size="xs" onClick={() => runAction(a.id, c)}>{actionIcon(a, c)}{labelOf(a, c)}</Button>
        : <ActionButton key={a.id} action={a} c={c} />)}
    </Toolbar>
  );
}

/** One registry action as an icon button: hidden when it does not apply, its reason in the tooltip when disabled. */
export function ActionButton({ action, c, surface = 'panel', tooltipSide }: { action: Action; c: ActionContext; surface?: 'panel' | 'viewport'; tooltipSide?: 'top' | 'right' | 'bottom' | 'left' }) {
  const st = actionState(action.id, c);
  if (!st.visible) return null;
  // modes and part tools are one radio group (one checked); other actions are independent toggles (pressed)
  const exclusive = EXCLUSIVE_GROUPS.includes(action.group);
  return <IconButton surface={surface} tooltipSide={tooltipSide} label={st.label} detail={st.detail} keys={action.keys} disabledReason={st.reason}
    pressed={exclusive ? undefined : st.pressed} checked={exclusive ? !!st.pressed : undefined}
    icon={actionIcon(action, c)} onClick={() => runAction(action.id, c)} />;
}
