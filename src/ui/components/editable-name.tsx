import * as React from 'react';
import { Pencil } from 'lucide-react';
import { IconButton } from './icon-button';
import { TruncatedTooltip } from './tooltip';

/**
 * The one way to edit a name in place (parts list, part card, build name; docs/design-system.md "Names").
 * Start: double-click the name, F2 while it has focus, the ✎ button (`pencil`), or a single click where the name has
 * no other click job (`editOnClick`). Enter or leaving the field keeps the new name, Esc puts the old one back.
 * The full name shows in a tooltip only when it is cut off. A name that is empty or unchanged after trimming commits nothing, so the caller's command never runs for it.
 */
export function nameEdit(next: string, current: string): string | undefined {
  const v = next.trim();
  return v && v !== current.trim() ? v : undefined;
}

export interface EditableNameProps extends Omit<React.ComponentProps<'button'>, 'value' | 'onDoubleClick'> {
  value: string;
  /** Accessible name of the field and the button: "Part name", "Build name". */
  label: string;
  editing: boolean;
  onEditingChange(editing: boolean): void;
  /** Called once per edit, only with a real change (see nameEdit). */
  onRename(name: string): void;
  /** Shown instead of the plain value while not editing (e.g. a middle-truncated name). */
  display?: React.ReactNode;
  /** Tooltip shown when the name is cut off (default: the value). */
  tooltip?: React.ReactNode;
  /** A single click starts editing too: only where clicking the name does nothing else. */
  editOnClick?: boolean;
  /** A ✎ button after the name, shown while the pointer is over the name's row or the button has keyboard focus. */
  pencil?: boolean;
  /** Shown between the name and the ✎ (e.g. a Hint), so the hidden ✎ leaves no gap after the name. */
  after?: React.ReactNode;
  maxLength?: number;
  /** Class on the input while editing. */
  fieldClassName?: string;
}

export function EditableName({ value, label, editing, onEditingChange, onRename, display, tooltip, editOnClick, pencil, after,
  maxLength = 120, className, fieldClassName, onClick, onKeyDown, ...button }: EditableNameProps) {
  if (editing) {
    return <><NameField value={value} label={label} maxLength={maxLength} className={fieldClassName}
      onDone={(next) => { onEditingChange(false); if (next !== undefined) onRename(next); }} />{after}</>;
  }
  const name = (
    <button type="button" data-slot="editable-name" className={className} {...button}
      aria-label={button['aria-label'] ?? value}
      onClick={(e) => { onClick?.(e); if (editOnClick && !e.defaultPrevented) onEditingChange(true); }}
      onDoubleClick={() => onEditingChange(true)}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.key === 'F2' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onEditingChange(true); }
      }}>
      {display ?? value}
    </button>
  );
  return <>
    <TruncatedTooltip content={tooltip ?? value}>{name}</TruncatedTooltip>
    {after}
    {pencil && <IconButton surface="ghost" className="name-pencil size-6" label={`Rename ${label.replace(/ name$/i, '').toLowerCase()}`} keys="F2" icon={<Pencil />} onClick={() => onEditingChange(true)} />}
  </>;
}

/** The field while editing: mounted per edit, so it starts from the current name; ends exactly once. */
function NameField({ value, label, maxLength, className, onDone }: {
  value: string; label: string; maxLength: number; className?: string; onDone(next: string | undefined): void;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const done = React.useRef(false);
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(keep ? nameEdit(draft, value) : undefined);
  };
  return (
    <input ref={input} data-slot="editable-name" className={className} aria-label={label}
      value={draft} maxLength={maxLength} spellCheck={false} size={Math.max(8, draft.length + 1)}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        // typing a name never triggers app shortcuts (rows around it take arrows, F2, Delete), except the app's file
        // keys: Ctrl+S / Ctrl+O reach the global handler, which commits the name and then saves or opens
        if (!((e.ctrlKey || e.metaKey) && !e.altKey && /^[so]$/i.test(e.key))) e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      }}
      onBlur={() => finish(true)} />
  );
}
