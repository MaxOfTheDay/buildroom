import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { IconButton } from '../ui/components/icon-button';
import { engravedText } from '../geometry/label-font';
import { labelCount } from '../core/commands/ops/label';
import { labelOrder } from '../core/model/label-order';
import { meshes } from '../geometry/client';
import { useScene } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { EDIT_STAGES } from '../core/stages/stages';
import type { StageId } from '../core/model/types';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/components/select';
import { Button } from '../ui/components/button';
import { Hint } from '../ui/components/hint';
import { TruncatedTooltip } from '../ui/components/tooltip';
import { Field, SectionHintSlot } from '../ui/components/panel';
import { PartCopies } from './PartCopies';
import { useDrawerRequest, closeTool, startRename, stopRename, useRename, type Tool } from './drawer';
import { run } from '../core/model/store';
import { FILE_UNITS, FILE_UNIT_LABEL, fileUnits } from '../core/commands/ops/units';
import type { FileUnits } from '../core/model/types';
import { EditableName } from '../ui/components/editable-name';
import { toolLabel, toolApplies, PartActions } from './PartStrip';
import { PartIssues } from './InspectSection';
import { TransformSection, useSelectionSummary } from './TransformSection';
import { isPartial, selectionScope, shapeReach } from '../core/model/scope';
import { runAction } from './actions';
import { ScaleSection } from './ScaleSection';
import { CutSection } from './CutSection';
import { LabelSection, openLabel } from './LabelSection';

/** The part tool open for the selection in this stage, if any (Scale, Cut, Label). */
export function useOpenTool(stage: StageId): Tool | undefined {
  const { tool } = useDrawerRequest();
  const hasSelection = useScene((s) => s.selection.some((id) => s.build.instances[id]));
  return tool && hasSelection && EDIT_STAGES.includes(stage) && toolApplies(tool) ? tool : undefined;
}

/**
 * The selected part(s), under the parts list: the part card, its checks and the numeric transform while Move or
 * Rotate is on; or, once a part tool is picked, that tool ("Bell › Cut"). The right panel never shows the part.
 */
export function PartInspector({ stage }: { stage: StageId }) {
  const tool = useOpenTool(stage);
  const sum = useSelectionSummary();
  if (!sum) return null;
  return (
    <section className="inspector" aria-label={tool ? `${sum.title}: ${toolLabel(tool)}` : 'Selected part'}>
      {tool ? <ToolView tool={tool} title={sum.title} /> : <div className="inspector-body"><PartCard stage={stage} /></div>}
    </section>
  );
}

/** One tool for the selection: back, "Part › Tool", then its settings. Esc goes back. */
function ToolView({ tool, title }: { tool: Tool; title: string }) {
  const back = useRef<HTMLButtonElement>(null);
  // the tool's Section has no title row of its own (this header names it): its ⓘ goes here, next to the name
  const [hintSlot, setHintSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, [tool]);
  // Scale part and Cut change the shape, so every copy of the part; Label marks only the selected copies
  const reach = useScene((s) => (tool === 'label' ? '' : shapeReach(s.build, [...new Set(s.selection.map((id) => s.build.instances[id]?.partId).filter((p): p is string => !!p))])));
  const body = tool === 'scale' ? <ScaleSection /> : tool === 'cut' ? <CutSection /> : <LabelSection />;
  return <>
    <header className="inspector-head">
      <Button ref={back} variant="ghost" size="icon-xs" aria-label={`Back to ${title}`} title="Back (Esc)" onClick={closeTool}><ChevronLeft /></Button>
      <h2 className="truncate"><span className="crumb">{title} ›</span> {toolLabel(tool)}{reach && <span className="crumb"> · {reach}</span>}</h2>
      <span ref={setHintSlot} className="hint-slot" />
    </header>
    {/* Esc goes back through the global shortcut (cancels a running preview first) */}
    <SectionHintSlot.Provider value={hintSlot}><div className="tool-body">{body}</div></SectionHintSlot.Provider>
  </>;
}

/**
 * Name (rename with ✎ or F2), size, facts behind ⓘ, a units chip only when the file had none, and the
 * part's instant actions, with its problems (and their fixes) first, right under the name. Then the numeric position
 * while Move or Rotate is on.
 */
function PartCard({ stage }: { stage: StageId }) {
  const sum = useSelectionSummary();
  const { mode } = useDrawerRequest();
  const partIds = useScene((s) => [...new Set(s.selection.map((id) => s.build.instances[id]?.partId).filter(Boolean))].join(','));
  const single = !!partIds && !partIds.includes(',');
  const hasIssues = useIssues((s) => single && s.issues.some((i) => i.partId === partIds));
  const rename = useRename();
  const partName = useScene((s) => (single ? s.build.parts[partIds]?.name : undefined) ?? '');
  const partial = useScene((s) => isPartial(selectionScope(s.build, s.selection)));
  if (!sum) return null;
  return <>
    <div className="part-card">
      <div className="part-card-head">
        {single
          ? <h2 className="min-w-0 flex items-center gap-1"><EditableName value={partName} tooltip={sum.title} label="Part name" pencil fieldClassName="flex-1"
              editing={rename.partId === partIds && rename.where === 'card'} onEditingChange={(on) => (on ? startRename(partIds, 'card') : stopRename())}
              onRename={(name) => void run('parts.rename', { partId: partIds, name })} display={sum.title}
              after={sum.facts.length > 0 && <Hint>{sum.facts.join(' · ')}</Hint>} /></h2>
          : <TruncatedTooltip content={sum.title}><h2 className="truncate">{sum.title}</h2></TruncatedTooltip>}
        {!single && sum.facts.length > 0 && <Hint>{sum.facts.join(' · ')}</Hint>}
      </div>
      {/* which copies the card speaks for: a part is the shape, a copy is where one sits (src/core/model/scope.ts) */}
      {sum.scope && <p className="part-scope muted">{sum.scope}{partial && <> · <Button variant="quiet" size="inline" onClick={() => runAction('select.allCopies')}>Select all copies</Button></>}</p>}
      {/* attention first: what needs doing and its fix, straight under the name; nothing when the part is clean */}
      {hasIssues && <PartIssues />}
      <Field label="Size" wide>{sum.size}</Field>
      <PartCopies stage={stage} />
      {single && <FileUnitsField partId={partIds} stage={stage} />}
      <LabelField stage={stage} />
      {/* Repair sits on the part's check, where the problem is named */}
      <PartActions omit={hasIssues ? ['part.repair'] : undefined} />
    </div>
    {EDIT_STAGES.includes(stage) && mode !== 'select' && <TransformSection lockable={stage === 'place'} />}
  </>;
}

/**
 * The selected copies' labels, so a label shows without the 3D view and without opening the tool: one row per label
 * (text first … last in numbering order), a click opens Label on it, × removes it (undoable). Nothing when no copy is labelled.
 */
function LabelField({ stage }: { stage: StageId }) {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const count = labelCount(build, selection);
  if (!count) return null;
  const editable = EDIT_STAGES.includes(stage);
  return <>{Array.from({ length: count }, (_, k) => {
    const ids = labelOrder(build, selection.filter((i) => build.instances[i]?.labels?.[k]), 'position', (m) => meshes.info(m));
    const texts = ids.map((i) => engravedText(build.instances[i].labels![k].text));
    const raised = ids.some((i) => build.instances[i].labels![k].placement.raised);
    const shown = new Set(texts).size === 1 ? texts[0] : texts.length > 2 ? `${texts[0]} … ${texts.at(-1)}` : texts.join(', ');
    const of = selection.length > 1 && ids.length < selection.length ? ` (${ids.length} of ${selection.length})` : '';
    const name = count > 1 ? `Label ${k + 1}` : 'Label';
    return (
      <Field key={k} label={raised ? `${name} (raised)` : name} wide>
        <span className="flex min-w-0 items-center gap-1">
          <Button variant="quiet" size="inline" className="truncate" disabled={!editable} aria-label={`Edit label ${shown}`} onClick={() => openLabel(k)}>{shown}{of}</Button>
          {editable && <IconButton surface="ghost" label={`Remove label ${shown}`} icon={<X />} onClick={() => void run('instances.label', { ids, text: '', slot: k, face: '+z', height: 5, depth: 0.5 })} />}
        </span>
      </Field>
    );
  })}</>;
}

/**
 * File units, only for a file that had none: what it was modelled in. Choosing rescales the part once from how it is
 * read now (parts.setUnits, undoable), so it never compounds. Issue fixes and the next step focus it (askFileUnits).
 */
let handledAsk = 0;
function FileUnitsField({ partId, stage }: { partId: string; stage: StageId }) {
  const part = useScene((s) => s.build.parts[partId]);
  const { unitsAsk } = useDrawerRequest();
  const trigger = useRef<HTMLButtonElement>(null);
  // the ask may come before this field exists (it mounts with the selection the fix makes): answer each ask once
  useEffect(() => {
    if (unitsAsk === handledAsk) return;
    handledAsk = unitsAsk;
    requestAnimationFrame(() => { trigger.current?.scrollIntoView({ block: 'nearest' }); trigger.current?.focus(); });
  }, [unitsAsk]);
  const units = part && fileUnits(part);
  if (!part || !units) return null;
  const editable = EDIT_STAGES.includes(stage);
  return (
    <Field label="File units" labelId="file-units-label" hint="The file has no units. Choose what it was modelled in: the part is rescaled once, every copy follows, and undo puts it back.">
      <Select value={units} disabled={!editable} onValueChange={(v) => void run('parts.setUnits', { partIds: [partId], units: v as FileUnits })}>
        <SelectTrigger ref={trigger} className="w-full" aria-labelledby="file-units-label"><SelectValue /></SelectTrigger>
        <SelectContent>{FILE_UNITS.map((u) => <SelectItem key={u} value={u}>{FILE_UNIT_LABEL[u]}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
}
