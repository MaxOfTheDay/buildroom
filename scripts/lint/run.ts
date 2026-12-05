// npm run lint: oxlint (TypeScript, React, jsx-a11y + our design-system rules in plugin.mjs)
// and Stylelint (stylelint.config.mjs). Problems that existed when the baseline was taken are
// counted per file and rule in baseline.json and reported as warnings; anything beyond those
// counts fails. `npm run lint -- --update` rewrites the baseline (only after fixing, never to
// let new problems in; say so in the PR if you must).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const baselinePath = resolve(import.meta.dirname, 'baseline.json');
const update = process.argv.includes('--update');
const bin = (n: string) => resolve(root, 'node_modules/.bin', n);

interface Hit { file: string; rule: string; line: number; col: number; message: string }

function oxlint(): Hit[] {
  const r = spawnSync(bin('oxlint'), ['-f', 'json', 'src', 'scripts', 'test'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  const j = JSON.parse(r.stdout) as { diagnostics: { code: string; message: string; filename: string; labels?: { span: { line: number; column: number } }[] }[] };
  return j.diagnostics.map((d) => ({
    file: d.filename, rule: d.code, message: d.message,
    line: d.labels?.[0]?.span.line ?? 0, col: d.labels?.[0]?.span.column ?? 0,
  }));
}

function stylelint(): Hit[] {
  const r = spawnSync(bin('stylelint'), ['src/**/*.css', '-f', 'json', '--allow-empty-input'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = r.stdout.trim() || r.stderr.trim();
  const j = JSON.parse(out) as { source: string; warnings: { rule: string; text: string; line: number; column: number }[] }[];
  return j.flatMap((f) => f.warnings.map((w) => ({
    file: relative(root, f.source), rule: `stylelint(${w.rule})`, message: w.text, line: w.line, col: w.column,
  })));
}

const hits = [...oxlint(), ...stylelint()];
const counts: Record<string, Record<string, number>> = {};
for (const h of hits) (counts[h.file] ??= {})[h.rule] = (counts[h.file]?.[h.rule] ?? 0) + 1;

if (update) {
  const sorted = Object.fromEntries(Object.keys(counts).sort().map((f) => [f, Object.fromEntries(Object.entries(counts[f]).sort())]));
  writeFileSync(baselinePath, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`Baseline written: ${hits.length} known problems in ${Object.keys(counts).length} files.`);
  process.exit(0);
}

const base: Record<string, Record<string, number>> = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : {};
let known = 0;
const failures: string[] = [];
for (const [file, rules] of Object.entries(counts)) {
  for (const [rule, n] of Object.entries(rules)) {
    const allowed = base[file]?.[rule] ?? 0;
    known += Math.min(n, allowed);
    if (n > allowed) {
      const lines = hits.filter((h) => h.file === file && h.rule === rule)
        .map((h) => `  ${file}:${h.line}:${h.col}  ${h.message}  [${rule}]`);
      failures.push(`${file}: ${rule} ${n} (baseline ${allowed})\n${lines.join('\n')}`);
    }
  }
}
let fixed = 0;
for (const [file, rules] of Object.entries(base))
  for (const [rule, n] of Object.entries(rules)) fixed += Math.max(0, n - (counts[file]?.[rule] ?? 0));

console.log(`lint: ${known} known problems (baselined, warnings)${fixed ? `, ${fixed} fixed since the baseline: run npm run lint -- --update` : ''}.`);
if (failures.length) {
  console.error(`\nNew lint problems (the baseline only covers code that existed before):\n\n${failures.join('\n\n')}`);
  process.exit(1);
}
