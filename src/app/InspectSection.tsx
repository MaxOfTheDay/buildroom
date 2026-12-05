import { useScene, run } from '../core/model/store';
import { useIssues, focusIssue, setMinWall, setViewMode } from '../core/issues/store';
import { NumberField } from '../ui/NumberField';
import { startPreview } from '../core/commands/preview';
import { lastRepairReports } from '../core/commands/ops/repair';
import type { Issue } from '../core/model/types';
import { showIssue, fix } from './IssuesTray';
import { getCommand } from '../core/commands/registry';

/** Inspect stage: build health, and the selected part's issues with fixes (mockup "Inspect"). */
export function InspectSection() {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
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
  const selPart = selection.length === 1 ? build.parts[build.instances[selection[0]]?.partId] : undefined;
  const selIssues = selPart ? byPart.get(selPart.id) ?? [] : [];
  const report = selPart && lastRepairReports.get(selPart.id);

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
          <span><b style={{ color: 'var(--ink)' }}>{fixable.length}</b> auto-fixable</span>
          <span><b style={{ color: 'var(--ink)' }}>{attention}</b> need attention</span>
          {pending > 0 && <span>checking {pending}…</span>}
        </div>
        {fixable.length > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => run('parts.repair', { partIds: fixable })}>Auto-fix {fixable.length} part{fixable.length === 1 ? '' : 's'}</button>
            <button className="btn" onClick={() => startPreview('parts.repair', { partIds: fixable })}>Preview</button>
          </div>
        )}
        <p className="muted">Repairs run in the background. Keep working; undo any fix.</p>
      </section>
      <section>
        <h2>Wall thickness</h2>
        <div className="xyz" style={{ gridTemplateColumns: '1fr 90px' }}>
          <label htmlFor="minwall" className="muted">Minimum wall (mm)</label>
          <NumberField label="Minimum wall in millimetres" value={minWall} step={0.1} min={0.05} onCommit={setMinWall} />
        </div>
        <p className="muted">{measuring ? 'Measuring walls in the background…' : 'Walls thinner than this are flagged. Check the value for your material and machine; 0.8 mm is only a starting point.'}</p>
        <div className="toolrow"><button className="btn" onClick={() => setViewMode('thickness')}>Show heatmap</button></div>
      </section>
      {selPart && (
        <section>
          <h2>{selPart.name}</h2>
          {selIssues.length === 0 ? <p className="muted">{report ? `Repaired: ${describe(report)}.` : 'No mesh problems found.'}</p> : selIssues.map((i) => (
            <div key={i.id} className={`issue-card ${i.severity}`}>
              <div>{i.message}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {i.fixCommandId && <button className="btn primary small-primary" onClick={() => fix(i)}>{getCommand(i.fixCommandId)?.label}</button>}
                {i.fixCommandId === 'parts.repair' && <button className="btn small" onClick={() => startPreview(i.fixCommandId!, { partIds: [selPart.id] })}>Preview</button>}
                <button className="btn small" onClick={() => { showIssue(i); focusIssue(i.id); }}>Show on part</button>
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function describe(r: { holesFilled: number; flipped: number; removedDegenerate: number; removedDuplicate: number }) {
  const parts = [r.holesFilled && `${r.holesFilled} hole${r.holesFilled === 1 ? '' : 's'} filled`, r.flipped && `${r.flipped} triangles turned outward`, r.removedDegenerate && `${r.removedDegenerate} empty triangles removed`, r.removedDuplicate && `${r.removedDuplicate} duplicates removed`].filter(Boolean);
  return parts.length ? parts.join(', ') : 'nothing to change';
}
