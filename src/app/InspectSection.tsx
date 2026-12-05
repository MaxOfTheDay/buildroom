import { Eye, Layers, Wrench } from 'lucide-react';
import { useScene, run } from '../core/model/store';
import { useIssues, focusIssue, setMinWall, setViewMode } from '../core/issues/store';
import { NumberField } from '../ui/components/number-field';
import { Button } from '../ui/components/button';
import { IssueNote } from '../ui/components/severity';
import { startPreview } from '../core/commands/preview';
import { lastRepairReports } from '../core/commands/ops/repair';
import type { Issue } from '../core/model/types';
import { showIssue, fix } from './IssuesTray';
import { Hint } from '../ui/components/hint';
import { getCommand } from '../core/commands/registry';

/** Inspect stage: build health and the wall-thickness setting. The selected part's checks are in the selection drawer. */
export function InspectSection() {
  const build = useScene((s) => s.build);
  const issues = useIssues((s) => s.issues);
  const pending = useIssues((s) => s.pending);
  const minWall = useIssues((s) => s.minWall);
  const measuring = useIssues((s) => s.measuring);
  const parts = Object.values(build.parts);
  if (!parts.length) return null;
  const byPart = new Map<string, Issue[]>();
  for (const i of issues) if (i.partId) byPart.set(i.partId, [...(byPart.get(i.partId) ?? []), i]);
  const fixable = parts.filter((p) => byPart.get(p.id)?.some((i) => i.fixCommandId === 'parts.repair')).map((p) => p.id);
  const attention = parts.filter((p) => byPart.get(p.id)?.some((i) => !i.fixCommandId && i.severity !== 'info') && !fixable.includes(p.id)).length;
  const ready = parts.length - fixable.length - attention;

  return (
    <>
      <section>
        <h2>Build health</h2>
        <div className="health" aria-hidden="true">
          {ready > 0 && <div style={{ flex: ready, background: 'var(--good)' }} />}
          {fixable.length > 0 && <div style={{ flex: fixable.length, background: 'var(--warn-soft)' }} />}
          {attention > 0 && <div style={{ flex: attention, background: 'var(--bad)' }} />}
        </div>
        <div className="muted" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
          <span><b style={{ color: 'var(--ink)' }}>{ready}</b> ready</span>
          <span><b style={{ color: 'var(--ink)' }}>{fixable.length}</b> can be repaired</span>
          <span><b style={{ color: 'var(--ink)' }}>{attention}</b> need attention</span>
          {pending > 0 && <span>checking {pending}…</span>}
        </div>
        {fixable.length > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            <Button className="flex-1" onClick={() => run('parts.repair', { partIds: fixable })}><Wrench />Repair {fixable.length} part{fixable.length === 1 ? '' : 's'}</Button>
            <Button variant="outline" onClick={() => startPreview('parts.repair', { partIds: fixable })}><Eye />Preview</Button>
          </div>
        )}
        <Hint corner>Repair closes holes, turns flipped triangles outward and removes empty ones. It runs in the background and can be undone.</Hint>
      </section>
      <section>
        <h2>Wall thickness</h2>
        <div className="xyz" style={{ gridTemplateColumns: '1fr 90px' }}>
          <label htmlFor="minwall" className="muted inline-flex items-center gap-1">Minimum wall<Hint>Walls thinner than this are flagged. Check the value for your material and machine; 0.8 mm is only a starting point.</Hint></label>
          <NumberField id="minwall" label="Minimum wall in millimetres" unit="mm" value={minWall} step={0.1} min={0.05} onCommit={setMinWall} size="sm" />
        </div>
        {measuring > 0 && <p className="muted" role="status">Measuring walls…</p>}
        <div className="toolrow"><Button variant="outline" size="sm" onClick={() => setViewMode('thickness')}><Layers />Show heatmap</Button></div>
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
