import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/app/ViewportHost', () => ({ activeViewport: undefined, activeInteraction: undefined }));
vi.mock('../src/app/PartsColumn', () => ({ openFiles: () => {} }));
vi.mock('../src/app/project', () => ({ pickProject: () => {}, saveBuild: () => {} }));
vi.mock('../src/app/samples', () => ({ addSampleBuild: () => {}, addSamples: () => {} }));
import { allActions, actionState, CARD_ACTIONS, MENU_ACTIONS, matchesKeys, getAction } from '../src/app/actions';

describe('action registry', () => {
  it('has unique ids and keys, and every listed id exists', () => {
    const ids = allActions().map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    const keys = allActions().flatMap((a) => (a.keys ? [a.keys] : []));
    expect(new Set(keys).size).toBe(keys.length);
    for (const id of [...MENU_ACTIONS, ...CARD_ACTIONS]) expect(() => getAction(id)).not.toThrow();
  });
  it('matches keys and chords', () => {
    const ev = (key: string, m: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });
    expect(matchesKeys('V', ev('v'))).toBe(true);
    expect(matchesKeys('V', ev('v', { ctrlKey: true }))).toBe(false);
    expect(matchesKeys('Mod+D', ev('d', { metaKey: true }))).toBe(true);
    expect(matchesKeys('Mod+D', ev('d'))).toBe(false);
    expect(matchesKeys('Delete', ev('Backspace'))).toBe(true);
    expect(matchesKeys('F2', ev('F2'))).toBe(true);
    expect(matchesKeys('1', ev('1', { altKey: true }))).toBe(false);
  });
  it('hides part actions without a selection and reports why New is disabled on an empty build', () => {
    expect(actionState('part.remove').visible).toBe(false);
    expect(actionState('tool.label').visible).toBe(false);
    const n = actionState('build.new');
    expect(n.ok).toBe(false);
    expect(n.reason).toMatch(/empty/);
    expect(actionState('mode.select').ok).toBe(true);
  });
});
