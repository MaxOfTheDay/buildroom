/**
 * Job summary: a printable HTML job sheet and a CSV part list for the shop floor.
 * Pure: everything it shows comes from the build, the machine profile, metrics and issues.
 */
import { issueText } from '../../core/issues/copy';
import type { Build, ExportContext, OutputAdapter } from '../../core/model/types';
import { effectiveVolume } from '../../machines';
import { safeFileName } from './names';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const csvCell = (v: string | number) => { const t = String(v); return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

export interface PartRow { name: string; file: string; quantity: number; triangles: number; volumeCm3: number; size: string; issues: number }

export function partRows(build: Readonly<Build>, ctx: Pick<ExportContext, 'info' | 'issues'>): PartRow[] {
  return Object.values(build.parts).map((p) => {
    const b = ctx.info(p.meshId)?.bounds;
    return {
      name: p.name, file: p.source.fileName,
      quantity: Object.values(build.instances).filter((i) => i.partId === p.id).length,
      triangles: ctx.info(p.meshId)?.triangles ?? 0,
      volumeCm3: (p.analysis?.volume ?? 0) / 1000,
      size: b ? `${fmt(b.max[0] - b.min[0], 1)} × ${fmt(b.max[1] - b.min[1], 1)} × ${fmt(b.max[2] - b.min[2], 1)}` : '',
      issues: ctx.issues.filter((i) => i.partId === p.id && !i.accepted).length,
    };
  }).filter((r) => r.quantity > 0);
}

export function jobCsv(rows: PartRow[]): string {
  const head = ['Part', 'Source file', 'Quantity', 'Size X × Y × Z (mm, as imported)', 'Volume each (cm³)', 'Triangles', 'Open issues'];
  return [head, ...rows.map((r) => [r.name, r.file, r.quantity, r.size, fmt(r.volumeCm3, 2), r.triangles, r.issues])].map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function jobHtml(build: Readonly<Build>, ctx: Pick<ExportContext, 'machine' | 'info' | 'issues' | 'metrics'>, title: string, date: Date): string {
  const v = effectiveVolume(ctx.machine, build.machineOverrides.buildVolume);
  const rows = partRows(build, ctx);
  const errors = ctx.issues.filter((i) => i.severity === 'error'), warnings = ctx.issues.filter((i) => i.severity === 'warning');
  const names = (pid?: string) => (pid && build.parts[pid]?.name) || '';
  const facts: [string, string][] = [
    ['Machine', `${ctx.machine.vendor} ${ctx.machine.model}${ctx.machine.verified ? '' : ' (profile not verified)'}`],
    ['Build volume', v.known ? `${fmt(v.size.x)} × ${fmt(v.size.y)} × ${fmt(v.size.z)} mm${v.userEntered ? ' (entered by the user)' : ''}` : 'unknown'],
    ...ctx.metrics.map((m): [string, string] => [m.label, `${fmt(m.value, m.digits ?? 0)}${m.unit ? ` ${m.unit}` : ''}`]),
    ['Open issues', errors.length || warnings.length ? `${errors.length} errors, ${warnings.length} warnings` : 'none'],
    // warnings the user accepted as designed (thin arms meant to be thin): named, so the printer knows they were seen
    ...(() => { const a = ctx.issues.filter((i) => i.accepted); return a.length ? [['Accepted warnings', a.map((i) => `${names(i.partId)}: ${i.title.replace(/, accepted$/, '').toLowerCase()}${i.detail ? ` (${i.detail})` : ''}`).join('; ')] as [string, string]] : []; })(),
  ];
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)} · job summary</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;color:#1b1f27;margin:32px;max-width:960px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 8px}
.sub{color:#5b6372;margin:0 0 20px}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 24px;margin:0}dt{color:#5b6372}dd{margin:0;font-variant-numeric:tabular-nums}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #dde1e8;font-variant-numeric:tabular-nums}
th{font-size:12px;color:#5b6372;font-weight:600}td.n,th.n{text-align:right}
.err{color:#b42318}.warn{color:#8a5a00}
@media print{body{margin:12mm}}
</style></head><body>
<h1>${esc(title)}</h1>
<p class="sub">Job summary from Buildroom · ${esc(date.toISOString().slice(0, 16).replace('T', ' '))} UTC</p>
<h2>Build</h2>
<dl>${facts.map(([k, x]) => `<dt>${esc(k)}</dt><dd>${esc(x)}</dd>`).join('')}</dl>
<h2>Parts</h2>
<table><thead><tr><th>Part</th><th>Source file</th><th class="n">Qty</th><th class="n">Size (mm)</th><th class="n">Volume each (cm³)</th><th class="n">Open issues</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.file)}</td><td class="n">${r.quantity}</td><td class="n">${esc(r.size)}</td><td class="n">${fmt(r.volumeCm3, 2)}</td><td class="n">${r.issues}</td></tr>`).join('\n')}
<tr><th>Total</th><th></th><th class="n">${rows.reduce((s, r) => s + r.quantity, 0)}</th><th></th><th class="n">${fmt(rows.reduce((s, r) => s + r.volumeCm3 * r.quantity, 0), 1)}</th><th class="n">${ctx.issues.length}</th></tr>
</tbody></table>
${errors.length || warnings.length ? `<h2>Open issues</h2><ul>${[...errors, ...warnings].map((i) => `<li class="${i.severity === 'error' ? 'err' : 'warn'}">${i.severity === 'error' ? 'Error' : 'Warning'}: ${esc(names(i.partId))}: ${esc(issueText(i))}</li>`).join('')}</ul>` : ''}
</body></html>
`;
}

export const jobSummary: OutputAdapter = {
  id: 'job-summary',
  label: 'Job summary',
  description: 'A printable job sheet (HTML) and a part list (CSV) with quantities, volumes and open issues.',
  technologies: ['polymer-pbf', 'metal-pbf', 'vpp', 'mex'],
  async export(build, ctx) {
    const title = build.name;
    const base = safeFileName(build.name);
    return [
      { fileName: `${base}-job.html`, blob: new Blob([jobHtml(build, ctx, title, new Date())], { type: 'text/html' }) },
      { fileName: `${base}-parts.csv`, blob: new Blob(['﻿' + jobCsv(partRows(build, ctx))], { type: 'text/csv' }) },
    ];
  },
};
