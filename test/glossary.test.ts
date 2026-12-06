import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Banned synonyms from docs/glossary.md, matched case-insensitively as whole words in user-facing strings. */
const BANNED = ['problem', 'problems', 'problem area', 'pre-flight', 'preflight', 'build health', 'frame all', 'frame build',
  'shaded', 'lock in place', 'auto-nest build', 'turn on z', 'add parts…'];

const dir = join(import.meta.dirname, '../src/app');
const files = readdirSync(dir).filter((f) => f.endsWith('.tsx') || f === 'actions.ts');

/** String literals and JSX text, with comments and palette keywords left out. */
function uiStrings(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/keywords[:=]\s*\{?\[[^\]]*\]\}?/g, '').replace(/className=("[^"]*"|\{[^}]*\})/g, '');
  const out: string[] = [];
  for (const m of code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`|>([^<>{}\n]+)</g)) out.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  return out;
}

describe('glossary', () => {
  it('src/app uses no banned synonyms in UI text', () => {
    const hits: string[] = [];
    for (const f of files) {
      for (const s of uiStrings(readFileSync(join(dir, f), 'utf8'))) {
        for (const b of BANNED) if (new RegExp(`(^|[^a-z-])${b.replace(/[-]/g, '\\-')}([^a-z]|$)`, 'i').test(s)) hits.push(`${f}: "${s.trim().slice(0, 60)}" uses "${b}"`);
      }
    }
    expect(hits).toEqual([]);
  });
});
