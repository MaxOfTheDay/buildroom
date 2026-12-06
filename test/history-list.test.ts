/**
 * The history list (HistoryMenu.tsx): every row knows its time and the copies it added or changed, the bottom row says
 * what it is (empty build, restored build, oldest kept state), quantity changes merge until another step comes, and a
 * jump of more than one step announces where the build is, with the way back.
 */
import { describe, expect, it, beforeEach, vi } from 'vitest';
import '../src/core/commands';
import { scene, run, select, resetScene, goToHistory, historyIndex, announceJump, loadBuild } from '../src/core/model/store';
import { baseLabel, History } from '../src/core/commands/history';

beforeEach(resetScene);
const st = () => scene.getState();
const ids = () => Object.keys(st().build.instances);

describe('history rows', () => {
  it('carry a time and the copies each step added or changed', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const first = ids()[0];
    await run('debug.addTestBox', { at: [60, 0, 0] });
    const second = ids().find((id) => id !== first)!;
    select([first]);
    await run('instances.setLocked', { ids: [first], locked: true });
    const rows = st().historyLabels;
    expect(rows.map((r) => r.ids)).toEqual([[first], [second], [first]]);
    expect(rows.every((r) => typeof r.at === 'number' && r.at > 0)).toBe(true);
  });

  it('starts from an empty build, and from a restored build after a restore', async () => {
    expect(baseLabel(st().historyBase, st().historyBase.trimmed)).toBe('Empty build');
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await loadBuild(st().build);
    expect(st().historyBase.kind).toBe('restored');
    expect(baseLabel(st().historyBase, st().historyBase.trimmed)).toBe('Restored from this browser');
  });

  it('names the oldest kept state once the limit dropped steps', () => {
    const h = new History();
    h.limit = 2;
    for (let i = 0; i < 3; i++) h.push({ commandId: 'x', label: `step ${i}`, forward: [], inverse: [], at: i, ids: [] });
    expect(h.dropped).toBe(1);
    expect(baseLabel(h.base, h.dropped > 0)).toBe('Oldest kept state');
  });
});

describe('quantity merge', () => {
  it('merges changes to one part until another step comes, however far apart', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const partId = Object.keys(st().build.parts)[0];
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await run('parts.setQuantity', { partId, quantity: 2 });
      vi.setSystemTime(Date.now() + 60_000);
      await run('parts.setQuantity', { partId, quantity: 3 });
      expect(st().historyLabels.map((r) => r.label).slice(-1)[0]).toMatch(/× 1 → 3$/);
      expect(st().historyLabels).toHaveLength(2);
      await run('build.rename', { name: 'Tray' });
      await run('parts.setQuantity', { partId, quantity: 4 });
      expect(st().historyLabels).toHaveLength(4);
    } finally { vi.useRealTimers(); }
  });
});

describe('jumps', () => {
  it('say where the build is and offer the way back; one step stays silent', async () => {
    for (let i = 0; i < 4; i++) await run('debug.addTestBox', { at: [i * 60, 0, 0] });
    scene.setState({ result: undefined });
    const from = historyIndex();
    goToHistory(3); announceJump(from);
    expect(st().result).toBeUndefined();
    goToHistory(1); announceJump(3);
    const r = st().result!;
    expect(r.text).toBe('Back to “Add test box”, 2 steps undone');
    expect(r.undoable).toBe(false);
    expect(r.action?.label).toBe('Redo 2 steps');
    r.action!.run();
    expect(historyIndex()).toBe(3);
    goToHistory(0); announceJump(3);
    expect(st().result!.text).toBe('Back to “Empty build”, 3 steps undone');
    goToHistory(4); announceJump(0);
    expect(st().result!.text).toBe('Forward to “Add test box”, 4 steps redone');
    expect(st().result!.instances).toHaveLength(4);
  });
});
