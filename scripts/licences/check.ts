/**
 * `npm run licences`: checks the licence of every production package (the whole tree under "dependencies",
 * shipped or not) against scripts/licences/policy.ts and fails on GPL/AGPL, non-commercial, unknown or missing
 * licences. Shipped packages are checked again, more strictly, by the build itself (vite-plugin.ts).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { judge, licenceOf } from './policy';

const out = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], { encoding: 'utf8', maxBuffer: 64 << 20 });
const dirs = [...new Set(out.split('\n').slice(1).filter(Boolean))];
const seen = new Map<string, { licence: string; reason?: string }>();
for (const dir of dirs) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: unknown; licenses?: unknown };
  const licence = licenceOf(pkg);
  const v = judge(pkg.name, licence, false);
  seen.set(`${pkg.name}@${pkg.version}`, { licence, reason: v.ok ? undefined : v.reason });
}
const bad = [...seen].filter(([, s]) => s.reason);
const counts = new Map<string, number>();
for (const [, s] of seen) counts.set(s.licence || '(none)', (counts.get(s.licence || '(none)') ?? 0) + 1);
console.log(`${seen.size} production packages: ${[...counts].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} ${n}`).join(', ')}`);
if (bad.length) {
  console.error(`\nDisallowed licences (policy: scripts/licences/policy.ts):\n${bad.map(([id, s]) => `  ${id}: ${s.reason}`).join('\n')}`);
  process.exit(1);
}
console.log('All production licences are allowed.');
