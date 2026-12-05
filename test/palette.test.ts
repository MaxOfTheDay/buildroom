import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, resetScene } from '../src/core/model/store';
import { allCommands } from '../src/core/commands/registry';
import { invokeFromPalette, paletteCommands } from '../src/core/commands/palette';
import { formatShortcut, paletteFilter } from '../src/app/palette-format';

beforeEach(resetScene);

describe('command palette', () => {
  it('lists every command except gizmo-driven ones, each with a stage', () => {
    const listed = new Set(paletteCommands().map((c) => c.id));
    for (const c of allCommands()) expect(listed.has(c.id)).toBe(c.palette !== 'hidden');
    for (const c of paletteCommands()) expect(c.stage).toBeTruthy();
    expect(listed.has('instances.move')).toBe(false);
    expect(listed.has('build.autoNest')).toBe(true);
  });

  it('follows availability: selection commands appear once something is selected', async () => {
    expect(paletteCommands().find((c) => c.id === 'instances.duplicate')!.available).toBe(false);
    await run('debug.addTestBox');
    scene.setState({ selection: Object.keys(scene.getState().build.instances) });
    expect(paletteCommands().find((c) => c.id === 'instances.duplicate')!.available).toBe(true);
  });

  it('puts the current stage first and leaves out what is unavailable', async () => {
    await run('debug.addTestBox');
    const inspectFirst = paletteCommands(undefined, 'inspect').filter((c) => c.available);
    expect(inspectFirst[0].stage).toBe('inspect');
    // the default machine has a known volume, so there is no volume to set
    expect(inspectFirst.some((c) => c.id === 'machine.setBuildVolume')).toBe(false);
  });

  it('runs plain commands, opens panels for commands with parameters', async () => {
    await run('debug.addTestBox');
    scene.setState({ selection: Object.keys(scene.getState().build.instances), stage: 'import' });
    await invokeFromPalette('instances.duplicate');
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(2);
    await invokeFromPalette('parts.cut');
    expect(scene.getState().stage).toBe('inspect');
    expect(Object.keys(scene.getState().build.instances)).toHaveLength(2);
  });

  it('opens a preview instead of applying for preview commands', async () => {
    await run('debug.addTestBox');
    await invokeFromPalette('build.autoNest').catch(() => {}); // no geometry worker in tests: the preview may fail
    expect(scene.getState().canUndo).toBe(true);
    expect(scene.getState().historyLabels.map((l) => l.label)).not.toContain('Auto-nest');
  });

  it('formats shortcuts and filters by words', () => {
    expect(formatShortcut('Mod+D', true)).toBe('⌘D');
    expect(formatShortcut('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z');
    expect(paletteFilter('Use EOS P 396', 'eos 396')).toBeGreaterThan(0);
    expect(paletteFilter('Use EOS P 396', 'hp')).toBe(0);
    expect(paletteFilter('Go to Place', 'stage', ['stage'])).toBe(0.5);
  });
});
