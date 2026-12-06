import { Field, Section, Actions, Note } from '../ui/components/panel';
import { LengthField } from './LengthField';
import { Swatch } from './ViewMenus';
import { colourSource } from '../viewport/view-modes';
import { useScene } from '../core/model/store';
import { useIssues, focusIssue, setMinWall, setColour } from '../core/issues/store';
import { Button } from '../ui/components/button';
import { IssueList, IssueRow } from '../ui/components/issue-row';
import { startPreview } from '../core/commands/preview';
import { lastRepairReports } from '../core/commands/ops/repair';
import { showIssue, fix, fixAll, fixTarget, AcceptButton } from './IssuesTray';
import { repairTarget } from '../core/issues/fix-target';
import { FixButton, reachNote, runFix } from './FixButton';
import { askFileUnits } from './drawer';
import { groupIssues } from '../core/issues/group';
import { getCommand } from '../core/commands/registry';

/**
 * Inspect stage: the wall-thickness setting. Issue counts live on the rail and in the Issues tray (with Repair all),
 * the next step in the stage header; the selected part's checks are in PartIssues.
 */
export function InspectSection() {
  const hasParts = useScene((s) => Object.keys(s.build.parts).length > 0);
  const minWall = useIssues((s) => s.minWall);
  if (!hasParts) return null;

  return (
    <Section title="Wall thickness">
      <Field label="Minimum wall" htmlFor="minwall" hint="Walls thinner than this are flagged. Check the value for your material and machine; 0.8 mm is only a starting point.">
        <LengthField id="minwall" label="Minimum wall" value={minWall} step={0.1} min={0.05} onCommit={setMinWall} />
      </Field>
      <Actions><Button variant="outline" size="sm" onClick={() => setColour('thickness')}><Swatch bg={colourSource('thickness').swatch} />Show heatmap</Button></Actions>
    </Section>
  );
}

function describe(r: { holesFilled: number; flipped: number; removedDegenerate: number; removedDuplicate: number }) {
  const parts = [r.holesFilled && `${r.holesFilled} hole${r.holesFilled === 1 ? '' : 's'} filled`, r.flipped && `${r.flipped} triangles turned outward`, r.removedDegenerate && `${r.removedDegenerate} empty triangles removed`, r.removedDuplicate && `${r.removedDuplicate} duplicates removed`].filter(Boolean);
  return parts.length ? parts.join(', ') : 'nothing to change';
}

/**
 * The selected part's issues, first thing under its name on the part card (attention first; nothing when clean): one IssueRow
 * each (title · detail, the why behind ⓘ). The row is the link (shows the issue on the part); the one button is the fix, and Repair opens its preview like every Repair, and says when it reaches more copies than the picked ones.
 */
export function PartIssues() {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const issues = useIssues((s) => s.issues);
  const focused = useIssues((s) => s.focused);
  const partIds = [...new Set(selection.map((id) => build.instances[id]?.partId).filter(Boolean))] as string[];
  if (partIds.length !== 1) return <Note>Select copies of one part to see its checks.</Note>;
  const selPart = build.parts[partIds[0]];
  const selIssues = issues.filter((i) => i.partId === selPart.id);
  const report = lastRepairReports.get(selPart.id);
  return (
    <section aria-label="Checks" className="part-attention">
      {selIssues.length === 0 ? <Note>{report ? `Repaired: ${describe(report)}.` : 'No mesh issues found.'}</Note> : (
        <IssueList>
          {groupIssues(selIssues).map((g) => {
            const i = g.issues[0];
            // File units is a field on this card: the row points at it instead of a second control (askFileUnits)
            const units = i.fixCommandId === 'parts.setUnits';
            const target = i.fixCommandId === 'parts.repair' ? repairTarget(build, selIssues) : undefined;
            // placement and units fixes act on exactly the copies these issues name
            const other = !target && i.fixCommandId ? fixTarget(g.issues) : undefined;
            // Repair changes the shape, so every copy: say so when only some are picked ("all 3 copies")
            const reach = target ? reachNote(target.instanceIds.length, selection.filter((id) => build.instances[id]?.partId === selPart.id).length) : '';
            const action = i.fixCommandId && !units && (target
              ? <span className="inline-flex items-center gap-2">{reach && <span className="text-xs text-muted-foreground">{reach}</span>}
                  <FixButton size="xs" target={target} run={() => startPreview('parts.repair', { partIds: [selPart.id] })} note="Opens a preview first.">{getCommand(i.fixCommandId)?.label}</FixButton></span>
              : other ? <FixButton size="xs" target={other} run={() => runFix(other)}>{g.issues.length > 1 ? other.label : other.verb}</FixButton>
              : <Button size="xs" onClick={() => (g.issues.length > 1 ? fixAll(g.issues) : fix(i))}>{getCommand(i.fixCommandId)?.label}</Button>);
            // several copies of this part with the same kind: one line ("Overlap · 3 copies"), the first one shown on click
            return <IssueRow key={g.key} severity={g.severity} title={g.title} detail={g.issues.length > 1 ? g.summary : i.detail} hint={g.hint}
              focused={g.issues.some((x) => x.id === focused)} onShow={() => { showIssue(i); focusIssue(i.id); if (units) askFileUnits(); }} action={action || <AcceptButton issues={g.issues} />} />;
          })}
        </IssueList>
      )}
    </section>
  );
}
