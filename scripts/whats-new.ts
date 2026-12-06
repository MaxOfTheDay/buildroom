/**
 * "What's new" for the app (src/app/whats-new.ts): one line per merged pull request, read from git at build
 * time. GitHub writes the PR title as the first body line of its merge commit, so the titles people already
 * write become the list; nothing extra to maintain. The deploy checks out enough history (pages.yml).
 */
import { execSync } from 'node:child_process';

export interface Change { pr: number; title: string; date: string; commit: string }

const FIELD = '\x1f', RECORD = '\x1e';

/** Parse `git log --format=%h%x1f%cs%x1f%s%x1f%b%x1e` output; only "Merge pull request #N" commits count. */
export function parseMerges(log: string): Change[] {
  const out: Change[] = [];
  for (const rec of log.split(RECORD)) {
    const [commit, date, subject, body] = rec.trim().split(FIELD);
    const m = /^Merge pull request #(\d+)\b/.exec(subject ?? '');
    const title = (body ?? '').split('\n').map((l) => l.trim()).find(Boolean);
    if (m && commit && title) out.push({ pr: Number(m[1]), title, date, commit: commit.slice(0, 7) });
  }
  return out;
}

/** The newest `limit` merged PRs on this branch, newest first; empty outside a checkout or without history. */
export function recentChanges(limit = 40): Change[] {
  try {
    return parseMerges(execSync(`git log --first-parent --merges -n ${limit} --format=%h%x1f%cs%x1f%s%x1f%b%x1e HEAD`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch { return []; }
}
