import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/app/ViewportHost', () => ({ activeViewport: undefined, activeInteraction: undefined }));
vi.mock('../src/app/PartsColumn', () => ({ openFiles: () => {} }));
vi.mock('../src/app/project', () => ({ pickProject: () => {}, saveBuild: () => {} }));
vi.mock('../src/app/samples', () => ({ addSampleBuild: () => {}, addSamples: () => {} }));
import { allActions, actionContext, actionState, CARD_ACTIONS, EXCLUSIVE_GROUPS, MENU_ACTIONS, matchesKeys, getAction } from '../src/app/actions';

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
    // view digits by physical key: AZERTY types '&' on the 1 key without Shift; the numpad works too
    expect(matchesKeys('1', { ...ev('&'), code: 'Digit1' })).toBe(true);
    expect(matchesKeys('3', { ...ev('3'), code: 'Numpad3' })).toBe(true);
    expect(matchesKeys('7', { ...ev('è'), code: 'Digit7' })).toBe(true);
    expect(matchesKeys('1', { ...ev('&'), code: 'Digit2' })).toBe(false);
  });
  it('hides part actions without a selection and reports why New is disabled on an empty build', () => {
    expect(actionState('part.remove').visible).toBe(false);
    expect(actionState('tool.label').visible).toBe(false);
    const n = actionState('build.new');
    expect(n.ok).toBe(false);
    expect(n.reason).toMatch(/empty/);
    expect(actionState('mode.select').ok).toBe(true);
  });
  it('shows exactly one active tool in the strip, whatever mode and part tool are set', () => {
    const strip = allActions().filter((a) => EXCLUSIVE_GROUPS.includes(a.group));
    for (const mode of ['select', 'translate', 'rotate'] as const) {
      for (const tool of [undefined, 'scale', 'cut', 'label'] as const) {
        const c = { ...actionContext(), stage: 'inspect' as const, editing: true, ids: ['i1'], partIds: ['p1'], mode, tool };
        const active = strip.filter((a) => actionState(a.id, c).visible && actionState(a.id, c).pressed).map((a) => a.id);
        expect(active, `${mode} + ${tool ?? 'no tool'}`).toEqual([tool ? `tool.${tool}` : `mode.${mode === 'translate' ? 'move' : mode}`]);
      }
    }
  });
});
