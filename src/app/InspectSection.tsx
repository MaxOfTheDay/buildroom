import { Eye, Layers } from 'lucide-react';
import { LengthField } from './LengthField';
import { useScene } from '../core/model/store';
import { useIssues, focusIssue, setMinWall, setColour } from '../core/issues/store';
import { Button } from '../ui/components/button';
import { IssueNote } from '../ui/components/severity';
import { startPreview } from '../core/commands/preview';
import { lastRepairReports } from '../core/commands/ops/repair';
import { showIssue, fix } from './IssuesTray';
import { Hint } from '../ui/components/hint';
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
    <>
      <section>
        <h2>Wall thickness</h2>
        <div className="xyz" style={{ gridTemplateColumns: '1fr 90px' }}>
          <label htmlFor="minwall" className="muted inline-flex items-center gap-1">Minimum wall<Hint>Walls thinner than this are flagged. Check the value for your material and machine; 0.8 mm is only a starting point.</Hint></label>
          <LengthField id="minwall" label="Minimum wall" value={minWall} step={0.1} min={0.05} onCommit={setMinWall} size="sm" />
        </div>
        {measuring > 0 && <p className="muted" role="status">Measuring walls…</p>}
        <div className="toolrow"><Button variant="outline" size="sm" onClick={() => setColour('thickness')}><Layers />Show heatmap</Button></div>
      </section>
    </>
  );
}

function describe(r: { holesFilled: number; flipped: number; removedDegenerate: number; removedDuplicate: number }) {
  const parts = [r.holesFilled && `${r.holesFilled} hole${r.holesFilled === 1 ? '' : 's'} filled`, r.flipped && `${r.flipped} triangles turned outward`, r.removedDegenerate && `${r.removedDegenerate} empty triangles removed`, r.removedDuplicate && `${r.removedDuplicate} duplicates removed`].filter(Boolean);
  return parts.length ? parts.join(', ') : 'nothing to change';
}

/** The selected part's checks with their fixes (selection drawer, Repair tab). */
export function PartIssues() {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const issues = useIssues((s) => s.issues);
  const partIds = [...new Set(selection.map((id) => build.instances[id]?.partId).filter(Boolean))] as string[];
  if (partIds.length !== 1) return <p className="muted">Select copies of one part to see its checks.</p>;
  const selPart = build.parts[partIds[0]];
  const selIssues = issues.filter((i) => i.partId === selPart.id);
  const report = lastRepairReports.get(selPart.id);
  return (
        <section>
          <h2>Checks</h2>
          {selIssues.length === 0 ? <p className="muted">{report ? `Repaired: ${describe(report)}.` : 'No mesh problems found.'}</p> : selIssues.map((i) => (
            <IssueNote key={i.id} severity={i.severity} title={i.message} action={<>
              {i.fixCommandId && <Button size="xs" onClick={() => fix(i)}>{getCommand(i.fixCommandId)?.label}</Button>}
              {i.fixCommandId === 'parts.repair' && <Button size="xs" variant="outline" onClick={() => startPreview(i.fixCommandId!, { partIds: [selPart.id] })}><Eye />Preview</Button>}
              <Button size="xs" variant="outline" onClick={() => { showIssue(i); focusIssue(i.id); }}>Show on part</Button>
            </>} />
          ))}
        </section>
  );
}
