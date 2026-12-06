/**
 * Issues as the panel lists them (docs/design-system.md, "Issues"): one group per kind and severity, so four copies
 * outside the volume are one row "Outside build volume · 4 copies" with one fix; inside a group, one row per part
 * and detail ("Star ×2 · 12 mm over"). Pure, so the grouping is tested without a DOM.
 */
import type { Issue } from '../model/types';
import { PART_KINDS } from './copy';

export interface IssueRowModel { issue: Issue; issues: Issue[] }
export interface IssueGroupModel {
  key: string;
  severity: Issue['severity'];
  kind: string;
  title: string;
  hint?: string;
  issues: Issue[];
  rows: IssueRowModel[];
  /** "3 parts", "4 copies": distinct parts or copies, never issues (17 "Too close" pairs among 16 copies read "16 copies"). */
  summary: string;
  /** The one command that fixes every issue in the group, if there is one (a per-part choice such as file units never is). */
  groupFix?: string;
}

const PER_PART_FIXES = new Set(['parts.setUnits']);
const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function groupIssues(issues: readonly Issue[]): IssueGroupModel[] {
  const groups = new Map<string, IssueGroupModel>();
  for (const i of issues) {
    const key = `${i.severity}:${i.kind}`;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, severity: i.severity, kind: i.kind, title: i.title, hint: i.hint, issues: [], rows: [], summary: '' });
    g.issues.push(i);
    const row = g.rows.find((r) => r.issue.partId === i.partId && r.issue.detail === i.detail);
    if (row) row.issues.push(i); else g.rows.push({ issue: i, issues: [i] });
  }
  for (const g of groups.values()) {
    const parts = new Set(g.issues.map((i) => i.partId ?? i.id)).size;
    // a pair issue (overlap, too close) names two copies, and one copy can be in several pairs: count the copies
    const copies = new Set(g.issues.flatMap((i) => i.instanceId ? [i.instanceId, ...(i.others ?? [])] : [i.id])).size;
    g.summary = PART_KINDS.has(g.kind) ? count(parts, 'part', 'parts') : count(copies, 'copy', 'copies');
    const fixes = new Set(g.issues.map((i) => i.fixCommandId));
    const only = fixes.size === 1 ? [...fixes][0] : undefined;
    if (only && !PER_PART_FIXES.has(only)) g.groupFix = only;
  }
  return [...groups.values()];
}
