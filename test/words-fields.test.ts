import { describe, expect, it } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene, announce } from '../src/core/model/store';
import { engravedText, missingChars } from '../src/geometry/label-font';
import { labelMessage, setLabelPlacer } from '../src/core/commands/ops/label';
import { clampRange } from '../src/ui/numeric';
import { SCALE_PCT } from '../src/core/commands/ops/scale';

const st = () => scene.getState();

describe('label words', () => {
  it('shows the text as engraved and names what the font lacks', () => {
    expect(engravedText('Knob #1é')).toBe('Knob #1·');
    expect(missingChars('Knob #1é°')).toEqual(['é', '°']);
    const m = labelMessage(['Knob #1é'], 0.5);
    expect(m).toMatch(/^Engraves Knob #1· on 1 copy, 0\.5 mm deep in the exported file/);
    expect(m).toMatch(/no é: it is left out/);
    expect(labelMessage([], 0.5)).toBe('Removing labels.');
  });
  it('says when the text is wider than the side', () => {
    expect(labelMessage(['A01', 'A02'], 0.5, [{ text: 'A02', width: 30, room: 20, part: 'Knob' }])).toMatch(/A01 … A02 on 2 copies.*A02 is 30 mm wide, that side of Knob 20 mm: lower the text height\./);
  });
  it('keeps the template, so the tool reopens with it, and flags a too-wide label in the preview', async () => {
    setLabelPlacer(async () => ({ point: [0, 0, 10], normal: [0, 0, 1] }));
    resetScene();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    select(Object.keys(st().build.instances));
    expect(await run('instances.label', { ids: st().selection, text: 'J{nn}', face: '+z', faceSpace: 'build', height: 4, depth: 0.5, start: 5 })).toBe(true);
    const l = Object.values(st().build.instances)[0].labels![0];
    expect(l).toMatchObject({ text: 'J05', template: 'J{nn}', start: 5, side: '+z' });
    expect(st().result?.text).toMatch(/^Label/); // announced
  });
});

describe('fields hold to their range', () => {
  it('clamps', () => {
    expect(clampRange(500, 0, 20)).toBe(20);
    expect(clampRange(-3, 0)).toBe(0);
    expect(clampRange(7)).toBe(7);
  });
  it('scale command and fields share one limit', async () => {
    resetScene();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    const ok = await run('parts.scale', { partIds: [pid], factors: [SCALE_PCT.max / 100 + 1, 1, 1] });
    expect(ok).toBe(false);
    expect(st().error).toMatch(/Use 1 % to 10,000 % per axis/);
  });
});

describe('undo', () => {
  it('drops the toast of the step it took back and reselects copies it brings back', async () => {
    resetScene();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await run('debug.addTestBox', { at: [60, 0, 0] });
    const [a] = Object.keys(st().build.instances);
    select([a]);
    expect(await run('instances.delete')).toBe(true);
    expect(st().selection).toEqual([]);
    announce('Removed'); // stands in for the command's own toast
    scene.setState({ result: { ...st().result!, entry: 3 } });
    undo();
    expect(st().build.instances[a]).toBeTruthy();
    expect(st().selection).toEqual([a]);
    expect(st().result).toBeUndefined();
  });
});
