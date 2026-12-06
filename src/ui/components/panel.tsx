import * as React from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/ui/cn';
import { Hint, HintText } from '@/ui/components/hint';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/ui/components/collapsible';
import { Checkbox } from '@/ui/components/checkbox';

/**
 * Panel layout primitives: the parts every pane (context panel, part inspector, tools) is built from, so spacing,
 * alignment and type come from one place (docs/design-system.md, "Panel layout"). Values live in tokens.css
 * (--space-*, --inset-pane, --size-row, --width-value); the CSS is in app.css under "panel layout".
 *
 *   <Section title="Transform" hint="…" actions={…}>      title row: 13 px semibold, ⓘ, trailing actions
 *     <AxisFields label="Position" unit="mm">…</AxisFields>  X/Y/Z: one label + unit, the axis letter in each field
 *     <Field label="Minimum wall" htmlFor="…">…</Field>       label | value column (--width-value)
 *     <CheckField id="…" label="Uniform scale" …/>      an option: box then label, label clicks too
 *     <Disclosure label="Scale this copy only">…</Disclosure> advanced settings, closed by default
 *     <Actions>…</Actions>                                   buttons, left aligned, wrapping
 *   </Section>
 */

/**
 * Where a Section without its own title row puts its ⓘ: a pane header that already names it ("Bell › Cut") provides
 * an element here and the hint is shown next to that header instead of floating over the first field.
 */
export const SectionHintSlot = React.createContext<HTMLElement | null>(null);

export function Section({ title, hint, actions, titleHidden = false, children, className, ...rest }: {
  title: string;
  /** The why behind the section: a tooltip on the title's words (an ⓘ in the tool header when the title is hidden). */
  hint?: React.ReactNode;
  /** Small trailing controls on the title row (an icon button, a count). */
  actions?: React.ReactNode;
  /** The pane header already names this section (a tool): no title row; the hint goes to the header's slot. */
  titleHidden?: boolean;
} & Omit<React.ComponentProps<'section'>, 'title'>) {
  const slot = React.useContext(SectionHintSlot);
  const hintEl = hint ? <Hint label={`About ${title.toLowerCase()}`}>{hint}</Hint> : null;
  return (
    <section data-slot="section" aria-label={title} className={cn('ui-section', className)} {...rest}>
      {titleHidden
        ? slot && hintEl && createPortal(hintEl, slot)
        : <header className="ui-section-head"><h3>{hint ? <HintText hint={hint}>{title}</HintText> : title}</h3>{actions && <span className="ui-section-actions">{actions}</span>}</header>}
      {children}
    </section>
  );
}

/**
 * One property: label on the left, its control in the value column; every Field in a pane lines up. `wide` lets the
 * control take its own width (a segmented control), `stacked` puts it under the label at full width (text, long
 * choices). `note` is a short line under the control (a range, what the text will read).
 */
export function Field({ label, htmlFor, labelId, hint, hintIcon = false, note, wide = false, stacked = false, children, className }: {
  label: React.ReactNode;
  /** The control's id, for a native <label>. */
  htmlFor?: string;
  /** Without htmlFor: id of the label text, for aria-labelledby on a group (toggle group, select). */
  labelId?: string;
  /** The why, as a tooltip on the label's own words (HintText). */
  hint?: React.ReactNode;
  /** Jargon the reader may not know is explained: the hint as an ⓘ after the label instead (design-system rule "Hints"). */
  hintIcon?: boolean;
  note?: React.ReactNode;
  wide?: boolean;
  stacked?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const text = !hint ? label : hintIcon ? <>{label}<Hint>{hint}</Hint></> : <HintText hint={hint}>{label}</HintText>;
  return (
    <div data-slot="field" className={cn('ui-field', wide && 'wide', stacked && 'stacked', className)}>
      {htmlFor ? <label htmlFor={htmlFor} className="ui-field-label">{text}</label> : <span id={labelId} className="ui-field-label">{text}</span>}
      <div className="ui-field-value">{children}</div>
      {note && <p className="ui-field-note">{note}</p>}
    </div>
  );
}

/**
 * A value per axis (position, rotation, scale): the label and unit once, three fields carrying the axis letter
 * (NumberField `prefix`), so numbers never share their width with a repeated unit. Always one row of three: label
 * above it under 300 px, beside it from 300 (app.css container query); NumberField fitting keeps values from clipping. Children are the three fields.
 */
export function AxisFields({ label, unit, children }: { label: string; unit?: string; children: React.ReactNode }) {
  return (
    <fieldset data-slot="axis-fields" aria-label={label} className="ui-axis">
      <span className="ui-field-label">{label}{unit && <span className="ui-unit">{unit}</span>}</span>
      <div className="ui-axis-values">{children}</div>
    </fieldset>
  );
}

/** An independent on/off option in a panel: the box, then its label (clickable), then an optional ⓘ. */
export function CheckField({ id, label, checked, onCheckedChange, hint, disabled }: {
  id: string;
  label: React.ReactNode;
  checked: boolean;
  onCheckedChange(checked: boolean): void;
  hint?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <div data-slot="check-field" className="ui-check">
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(c) => onCheckedChange(c === true)} />
      <label htmlFor={id}>{label}</label>
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

/** Advanced or rarely used settings, closed until asked for (one disclosure level down; nothing opens by itself). */
export function Disclosure({ label, open, onOpenChange, defaultOpen, children }: {
  label: string;
  open?: boolean;
  onOpenChange?(open: boolean): void;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} defaultOpen={defaultOpen} className="ui-disclosure">
      <CollapsibleTrigger className="ui-disclosure-trigger"><ChevronRight aria-hidden />{label}</CollapsibleTrigger>
      <CollapsibleContent className="ui-disclosure-body">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** A row of buttons for the section: left aligned, wraps, one gap. */
export function Actions({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div data-slot="actions" className={cn('ui-actions', className)}>{children}</div>;
}

/** A short secondary line in a section (a state, a reason). Plain text in muted ink; explanations go in a Hint. */
export function Note({ children, className, ...rest }: React.ComponentProps<'p'>) {
  return <p data-slot="note" className={cn('ui-note', className)} {...rest}>{children}</p>;
}
