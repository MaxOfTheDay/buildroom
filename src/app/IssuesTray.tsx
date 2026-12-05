import { useState } from 'react';
import { Icon } from '../ui/icons';
import { useIssues, focusIssue } from '../core/issues/store';
import { useScene, run, select } from '../core/model/store';
import { getCommand } from '../core/commands/registry';
import { startPreview } from '../core/commands/preview';
import type { Issue } from '../core/model/types';
import { activeInteraction, activeViewport } from './ViewportHost';

type Filter = 'all' | 'error' | 'warning';
const SEV = { error: { label: 'Error', color: 'var(--bad)' }, warning: { label: 'Warning', color: 'var(--warn)' }, info: { label: 'Info', color: 'var(--muted)' } };

export function showIssue(issue: Issue) {
  focusIssue(issue.id);
  if (issue.instanceId) select([issue.instanceId]);
  requestAnimationFrame(() => { if (activeViewport && activeInteraction) activeViewport.frameBox(activeInteraction.selectionBox()); });
}

/** Run an issue's fix: repair takes the part, placement fixes act on the selected instance. */
export function fix(i: Issue) {
  if (i.fixCommandId === 'parts.repair') return run('parts.repair', { partIds: [i.partId!] });
  if (i.instanceId) select([i.instanceId]);
  return run(i.fixCommandId!);
}

export function IssuesTray() {
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const issues = useIssues((s) => s.issues);
  const counts = useIssues((s) => s.counts);
  const pending = useIssues((s) => s.pending);
  const focused = useIssues((s) => s.focused);
  const build = useScene((s) => s.build);
  const shown = issues.filter((i) => filter === 'all' || i.severity === filter);
  const fixable = [...new Set(issues.filter((i) => i.fixCommandId === 'parts.repair').map((i) => i.partId!))];
  const copies = (pid?: string) => (pid ? Object.values(build.instances).filter((i) => i.partId === pid).length : 0);
  const hasParts = Object.keys(build.parts).length > 0;

  return (
    <section className="tray" aria-label="Issues">
      <div className="tray-head">
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <h2>Issues</h2><Icon name={open ? 'chevron' : 'chevronUp'} size={14} color="var(--muted)" />
        </button>
        {issues.length > 0 && (['all', 'error', 'warning'] as const).map((f) => (
          <button key={f} className={`chip${filter === f ? ' on' : ''}`} aria-pressed={filter === f} onClick={() => { setFilter(f); setOpen(true); }}>
            {f === 'all' ? `All ${issues.length}` : f === 'error' ? `Errors ${counts.error}` : `Warnings ${counts.warning}`}
          </button>
        ))}
        {pending > 0 && <span className="muted" style={{ fontSize: 12 }}>Checking {pending} part{pending === 1 ? '' : 's'}…</span>}
        <div className="spacer" />
        {fixable.length > 0 && getCommand('parts.repair') && <button className="btn primary small-primary" onClick={() => run('parts.repair', { partIds: fixable })}>Fix all fixable ({fixable.length})</button>}
        {fixable.length > 0 && getCommand('parts.repair') && <button className="btn small" onClick={() => startPreview('parts.repair', { partIds: fixable })}>Preview</button>}
      </div>
      {open && (shown.length === 0 ? (
        <p>{!hasParts ? 'No parts yet. Import files and each one is checked for problems.' : pending ? 'Checking meshes…' : 'No issues found. Every part is closed and consistently oriented.'}</p>
      ) : (
        <div className="tray-list">
          <table>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id} className={i.id === focused ? 'focused' : ''}>
                  <td className="sev" style={{ color: SEV[i.severity].color }}>● {SEV[i.severity].label}</td>
                  <td className="name">{build.parts[i.partId!]?.name}{copies(i.partId) > 1 && <span className="q"> ×{copies(i.partId)}</span>}</td>
                  <td>{i.message}</td>
                  <td className="act"><button className="link" onClick={() => showIssue(i)}>Show</button></td>
                  <td className="act">{i.fixCommandId && getCommand(i.fixCommandId) && <button className="btn small" onClick={() => fix(i)}>{getCommand(i.fixCommandId)!.label}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
