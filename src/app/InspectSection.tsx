import { Layers } from 'lucide-react';
import { Field, Section, Actions, Note } from '../ui/components/panel';
import { LengthField } from './LengthField';
import { useScene } from '../core/model/store';
import { useIssues, focusIssue, setMinWall, setColour } from '../core/issues/store';
import { Button } from '../ui/components/button';
import { IssueNote } from '../ui/components/severity';
import { startPreview } from '../core/commands/preview';
import { lastRepairReports } from '../core/commands/ops/repair';
import { showIssue, fix } from './IssuesTray';
import { getCommand } from '../core/commands/registry';

/**
 * Inspect stage: the wall-thickness setting. Issue counts live on the rail and in the Issues tray (with Repair all),
 * the next step in the stage header; the selected part's checks are in PartIssues.
 */
export function InspectSection() {
  const hasParts = useScene((s) => Object.keys(s.build.parts).length > 0);
  const minWall = useIssues((s) => s.minWall);
  const measuring = useIssues((s) => s.measuring);
  if (!hasParts) return null;

  return (
    <Section title="Wall thickness">
      <Field label="Minimum wall" htmlFor="minwall" hint="Walls thinner than this are flagged. Check the value for your material and machine; 0.8 mm is only a starting point.">
        <LengthField id="minwall" label="Minimum wall" value={minWall} step={0.1} min={0.05} onCommit={setMinWall} size="sm" />
      </Field>
      {measuring > 0 && <Note role="status">Measuring walls…</Note>}
      <Actions><Button variant="outline" size="sm" onClick={() => setColour('thickness')}><Layers />Show heatmap</Button></Actions>
    </Section>
  );
}

function describe(r: { holesFilled: number; flipped: number; removedDegenerate: number; removedDuplicate: number }) {
  const parts = [r.holesFilled && `${r.holesFilled} hole${r.holesFilled === 1 ? '' : 's'} filled`, r.flipped && `${r.flipped} triangles turned outward`, r.removedDegenerate && `${r.removedDegenerate} empty triangles removed`, r.removedDuplicate && `${r.removedDuplicate} duplicates removed`].filter(Boolean);
  return parts.length ? parts.join(', ') : 'nothing to change';
}

/**
 * The selected part's problems, first thing under its name on the part card (attention first; nothing when clean). The message is the link (shows the problem on the part); the one
 * button is the fix, and Repair opens its preview like Repair… everywhere else.
 */
export function PartIssues() {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const issues = useIssues((s) => s.issues);
  const partIds = [...new Set(selection.map((id) => build.instances[id]?.partId).filter(Boolean))] as string[];
  if (partIds.length !== 1) return <Note>Select copies of one part to see its checks.</Note>;
  const selPart = build.parts[partIds[0]];
  const selIssues = issues.filter((i) => i.partId === selPart.id);
  const report = lastRepairReports.get(selPart.id);
  return (
    <section aria-label="Checks" className="part-attention">
      {selIssues.length === 0 ? <Note>{report ? `Repaired: ${describe(report)}.` : 'No mesh problems found.'}</Note> : selIssues.map((i) => (
        <IssueNote key={i.id} severity={i.severity}
          title={<Button variant="ghost" className="note-link" onClick={() => { showIssue(i); focusIssue(i.id); }}>{i.message}</Button>}
          action={i.fixCommandId && (i.fixCommandId === 'parts.repair'
            ? <Button size="xs" onClick={() => startPreview('parts.repair', { partIds: [selPart.id] })}>{getCommand(i.fixCommandId)?.label}…</Button>
            : <Button size="xs" onClick={() => fix(i)}>{getCommand(i.fixCommandId)?.label}</Button>)} />
      ))}
    </section>
  );
}
