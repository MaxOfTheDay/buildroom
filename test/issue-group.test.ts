import { describe, expect, it } from 'vitest';
import { groupIssues } from '../src/core/issues/group';
import type { Issue } from '../src/core/model/types';

const pair = (a: string, b: string): Issue => ({ id: `${a}:${b}:spacing`, severity: 'warning', kind: 'spacing', instanceId: a, others: [b], partId: 'p', title: 'Too close' });

describe('groupIssues summary', () => {
  it('counts copies, not pairs: three pairs among three copies read "3 copies"', () => {
    const [g] = groupIssues([pair('a', 'b'), pair('b', 'c'), pair('a', 'c')]);
    expect(g.issues).toHaveLength(3);
    expect(g.summary).toBe('3 copies');
  });
  it('counts a copy in several pairs once (17 pairs among 16 copies was "17 copies")', () => {
    const ids = Array.from({ length: 16 }, (_, i) => `c${i}`);
    const pairs = ids.slice(1).map((id) => pair(ids[0], id)).concat(pair('c1', 'c2'), pair('c3', 'c4')); // 17 pairs
    const [g] = groupIssues(pairs);
    expect(g.issues).toHaveLength(17);
    expect(g.summary).toBe('16 copies');
  });
  it('one issue per copy stays one copy each', () => {
    const out = (id: string): Issue => ({ id, severity: 'error', kind: 'out-of-volume', instanceId: id, partId: 'p', title: 'Outside build volume' });
    expect(groupIssues([out('a'), out('b')])[0].summary).toBe('2 copies');
  });
});
