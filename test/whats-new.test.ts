import { describe, expect, it } from 'vitest';
import { parseMerges } from '../scripts/whats-new';
import { changesSince, type Change } from '../src/app/whats-new';

const log = [
  ['d988afe', '2026-12-06', 'Merge pull request #110 from MaxOfTheDay/pwa-offline', 'Offline: service worker in prompt mode\n'],
  ['aaaaaaa', '2026-12-06', 'Merge branch main into x', 'whatever'],
  ['9f2d16e', '2026-12-06', 'Merge pull request #109 from MaxOfTheDay/coarse-first', '\nShow big parts before their detail levels are built'],
  ['bbbbbbb', '2026-12-06', 'Merge pull request #108 from MaxOfTheDay/empty', ''],
].map((f) => f.join('\x1f')).join('\x1e\n') + '\x1e';

const ch = (pr: number, commit: string): Change => ({ pr, title: `PR ${pr}`, date: '2026-12-06', commit });
const list = [ch(5, 'e'), ch(4, 'd'), ch(3, 'c'), ch(2, 'b'), ch(1, 'a'), ch(0, '0')];

describe("what's new", () => {
  it('reads merged pull requests and their titles from git, newest first', () => {
    expect(parseMerges(log)).toEqual([
      { pr: 110, title: 'Offline: service worker in prompt mode', date: '2026-12-06', commit: 'd988afe' },
      { pr: 109, title: 'Show big parts before their detail levels are built', date: '2026-12-06', commit: '9f2d16e' },
    ]);
  });
  it('lists what merged after the version seen last', () => {
    expect(changesSince('c', 'e', list).map((c) => c.pr)).toEqual([5, 4]);
  });
  it('shows nothing on a first visit or the same version', () => {
    expect(changesSince(null, 'e', list)).toEqual([]);
    expect(changesSince('e', 'e', list)).toEqual([]);
  });
  it('shows the newest few when the version seen last is not in the list', () => {
    expect(changesSince('zzz', 'e', list)).toHaveLength(5);
  });
});
