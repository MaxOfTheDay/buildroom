import { beforeEach, describe, expect, it } from 'vitest';
import { resetScene, scene } from '../src/core/model/store';
import { registerCommand } from '../src/core/commands/registry';
import { applyPreview, cancelPreview, previewNothingTicked, setPreviewItems, startPreview, togglePreviewItem } from '../src/core/commands/preview';
import { repairSteps } from '../src/core/commands/ops/repair';

// a fix of named parts: its preview lists the parts it was given, apply records what it ran on
const ran: string[][] = [];
const ALL = [{ id: 'a', name: 'Bauble', copies: ['a1', 'a2'] }, { id: 'b', name: 'Star', copies: ['b1'] }];
registerCommand<{ ids: string[] }>({
  id: 'test.items', label: 'Test fix', palette: 'hidden', isAvailable: () => true, stages: ['inspect'],
  async preview(_ctx, { ids }) {
    setPreviewItems(ALL.filter((x) => ids.includes(x.id)).map((x) => ({ ...x, change: `fixes ${x.name}` })), (on) => ({ ids: on.map((i) => i.id) }));
    return { dispose() {} };
  },
  async apply(_ctx, { ids }) { ran.push(ids); return []; },
});

beforeEach(() => { resetScene(); ran.length = 0; });
const items = () => scene.getState().preview?.items ?? [];

describe('preview of several parts (fix buttons rule 4)', () => {
  it('lists each part with its change, ticked', async () => {
    await startPreview('test.items', { ids: ['a', 'b'] });
    expect(items().map((i) => [i.name, i.change, i.on])).toEqual([['Bauble', 'fixes Bauble', true], ['Star', 'fixes Star', true]]);
    cancelPreview();
    expect(scene.getState().preview).toBeUndefined();
  });
  it('unticking a part previews and applies the rest, and keeps it listed in place', async () => {
    await startPreview('test.items', { ids: ['a', 'b'] });
    togglePreviewItem('a');
    await new Promise((r) => setTimeout(r, 0));
    expect(items().map((i) => [i.id, i.on])).toEqual([['a', false], ['b', true]]);
    await applyPreview();
    expect(ran).toEqual([['b']]);
  });
  it('nothing ticked turns Apply off; ticking again brings the part back', async () => {
    await startPreview('test.items', { ids: ['a', 'b'] });
    togglePreviewItem('a');
    togglePreviewItem('b');
    await new Promise((r) => setTimeout(r, 0));
    expect(previewNothingTicked(scene.getState().preview)).toBe(true);
    await applyPreview();
    expect(ran).toEqual([]);
    togglePreviewItem('b');
    await new Promise((r) => setTimeout(r, 0));
    expect(items().map((i) => i.on)).toEqual([false, true]);
    await applyPreview();
    expect(ran).toEqual([['b']]);
  });
  it('a new preview starts a fresh list', async () => {
    await startPreview('test.items', { ids: ['a', 'b'] });
    togglePreviewItem('a');
    await new Promise((r) => setTimeout(r, 0));
    await startPreview('test.items', { ids: ['b'] });
    expect(items().map((i) => i.id)).toEqual(['b']);
  });
});

describe('repair steps per part', () => {
  it('names what one part gets', () => {
    expect(repairSteps([{ holesFilled: 1, addedTriangles: 8, flipped: 0, removedDegenerate: 0, removedDuplicate: 0 }])).toEqual(['closes 1 hole']);
    expect(repairSteps([{ holesFilled: 0, addedTriangles: 0, flipped: 0, removedDegenerate: 0, removedDuplicate: 0 }])).toEqual([]);
  });
});
